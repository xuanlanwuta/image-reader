const els = {
  folderPath: document.getElementById('folder-path'),
  progress: document.getElementById('progress'),
  reselect: document.getElementById('reselect'),
  emptySelect: document.getElementById('empty-select'),
  empty: document.getElementById('empty-state'),
  list: document.getElementById('file-list'),
  reader: document.getElementById('reader'),
};

let state = { folder: null, items: [], activeIdx: -1, zoom: 1 };

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 3.0;

async function pickFolder() {
  // 把当前所在的目录作为对话框的默认位置,而不是 Electron 自己记忆的路径
  const folder = await window.api.selectFolder(state.folder || null);
  if (!folder) return;
  await loadFolder(folder);
}

// 启动时尝试恢复上次的文件夹(主进程负责失效降级)
async function tryRestoreLastFolder() {
  const last = await window.api.getLastFolder();
  if (!last) return;
  await loadFolder(last);
}

async function loadFolder(folder) {
  // 切换文件夹即重置:停下之前可能持续的滚屏 + 滚动归零 + 活动项归零
  stopHold();
  els.reader.scrollTop = 0;
  els.reader.scrollLeft = 0;

  const { items } = await window.api.listImages(folder);
  state.folder = folder;
  state.items = items;
  state.activeIdx = -1;
  state.zoom = 1;
  els.folderPath.textContent = folder;
  els.empty.classList.add('hidden');
  // 任何"成功加载一个文件夹"的入口都同步记忆(按钮选/←→切/启动恢复),下次启动回到这里
  window.api.setLastFolder(folder);
  // 左侧列表滚动也回到顶端
  if (els.list) els.list.parentElement && (els.list.parentElement.scrollTop = 0);
  els.list.innerHTML = '';

  if (items.length === 0) {
    els.list.innerHTML = '';
    els.reader.innerHTML = '<p style="color:#888;margin-top:40px;">该文件夹内没有图片。</p>';
    els.progress.textContent = '0 / 0';
    return;
  }

  // 左侧列表
  els.list.innerHTML = items.map((it, i) =>
    `<li data-idx="${i}"><span class="name">${it.name}</span><span class="meta">${it.sizeKB}KB</span></li>`
  ).join('');
  els.list.querySelectorAll('li').forEach(li => {
    li.addEventListener('click', () => {
      const i = parseInt(li.dataset.idx, 10);
      const block = document.getElementById(`img-${i}`);
      if (block) block.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });

  // 右侧图片 —— 并发加载前 12 张（首屏），其余懒加载
  els.reader.innerHTML = items.map((it, i) =>
    `<div class="image-block" id="img-${i}" data-idx="${i}">
       <div class="loading">加载中…</div>
     </div>`
  ).join('');

  await renderImages();
  setupObserver();
  // 渲染首张图后,再保险地把滚动钉死到顶端
  els.reader.scrollTop = 0;
  els.reader.scrollLeft = 0;
  // 让第一张自然成为当前阅读项
  state.activeIdx = 0;
  updateProgress();
  highlightFirstListItem();
}

function highlightFirstListItem() {
  els.list.querySelectorAll('li').forEach(li => li.classList.remove('active'));
  const first = els.list.querySelector('li[data-idx="0"]');
  if (first) {
    first.classList.add('active');
    first.scrollIntoView({ block: 'nearest' });
  }
}

async function renderImages() {
  const tasks = state.items.map(async (it, i) => {
    const block = document.getElementById(`img-${i}`);
    if (!block) return;
    const rect = block.getBoundingClientRect();
    // 仅当距离视口 ≤ 2 屏 时加载（懒加载）
    const shouldLoad = i < 12 || rect.top < window.innerHeight * 2;
    if (!shouldLoad) return;
    await renderOne(i);
  });
  await Promise.all(tasks);
}

async function renderOne(i) {
  const it = state.items[i];
  const block = document.getElementById(`img-${i}`);
  if (!block || block.dataset.loaded === '1') return;
  const dataUrl = await window.api.readImage(it.path);
  if (!dataUrl) {
    block.querySelector('.loading').textContent = '加载失败';
    return;
  }
  const img = new Image();
  img.onload = () => {
    block.querySelector('.loading').remove();
    block.appendChild(img);
    block.dataset.loaded = '1';
    // 记住该图原始尺寸,缩放时直接换 width/height
    img.dataset.nW = img.naturalWidth;
    img.dataset.nH = img.naturalHeight;
    applyZoom(img, state.zoom);
  };
  img.onerror = () => {
    block.querySelector('.loading').textContent = '图片解码失败';
  };
  img.src = dataUrl;
}

// 缩放：直接改 width/height，让布局自然撑开，避免 transform 带来的层叠/边距问题
function applyZoom(img, z) {
  const nW = parseFloat(img.dataset.nW);
  const nH = parseFloat(img.dataset.nH);
  if (!nW || !nH) return;
  img.style.width = (nW * z) + 'px';
  img.style.height = (nH * z) + 'px';
}

// Ctrl + 滚轮缩放,以鼠标所在图为锚点
function handleWheelZoom(e) {
  if (!e.ctrlKey) return;
  if (state.items.length === 0) return;
  e.preventDefault();
  const oldZoom = state.zoom;
  // 滚轮方向：向下(detail>0)为缩小,向上为放大；同时支持水平滚轮 pad
  const delta = -e.deltaY;  // 向上滚 deltaY<0 → +delta → 放大
  const factor = Math.exp(delta * 0.0015);  // 平滑指数缩放
  let newZoom = oldZoom * factor;
  newZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, newZoom));
  if (newZoom === oldZoom) return;

  // 锚点位置（相对阅读区视口）
  const reader = els.reader;
  const rect = reader.getBoundingClientRect();
  const anchorX = e.clientX - rect.left + reader.scrollLeft;
  const anchorY = e.clientY - rect.top + reader.scrollTop;
  // 也可用鼠标指向的那张图相对位置做更精准锚点,这里简化为「视口坐标」即可,因为图片按 viewport 同步缩放
  state.zoom = newZoom;

  // 更新所有已加载图
  document.querySelectorAll('.image-block img').forEach(img => applyZoom(img, newZoom));

  // 缩放后微调滚动位置,让鼠标下的内容视觉上不动
  // 新位置 = 旧位置 * newZoom / oldZoom
  const ratio = newZoom / oldZoom;
  reader.scrollLeft = anchorX * ratio - (e.clientX - rect.left);
  reader.scrollTop = anchorY * ratio - (e.clientY - rect.top);
}

// 双击复位
function handleDoubleClick(e) {
  if (state.items.length === 0) return;
  e.preventDefault();
  state.zoom = 1;
  document.querySelectorAll('.image-block img').forEach(img => applyZoom(img, 1));
}

function setupObserver() {
  const obs = new IntersectionObserver((entries) => {
    entries.forEach(e => {
      if (e.isIntersecting) {
        const i = parseInt(e.target.dataset.idx, 10);
        renderOne(i).catch(() => {});
      }
    });
  }, { rootMargin: '1200px 0px' });
  document.querySelectorAll('.image-block').forEach(b => obs.observe(b));

  // 当前阅读项高亮
  const highlight = new IntersectionObserver((entries) => {
    entries.forEach(e => {
      if (!e.isIntersecting) return;
      const i = parseInt(e.target.dataset.idx, 10);
      if (i === state.activeIdx) return;
      state.activeIdx = i;
      els.list.querySelectorAll('li').forEach(li => li.classList.remove('active'));
      const target = els.list.querySelector(`li[data-idx="${i}"]`);
      if (target) {
        target.classList.add('active');
        target.scrollIntoView({ block: 'nearest' });
      }
      updateProgress();
    });
  }, { root: els.reader, threshold: 0.4 });
  document.querySelectorAll('.image-block').forEach(b => highlight.observe(b));
}

function updateProgress() {
  const total = state.items.length;
  const cur = state.activeIdx >= 0 ? state.activeIdx + 1 : 0;
  els.progress.textContent = `${cur} / ${total}`;
}

els.reselect.addEventListener('click', pickFolder);
els.emptySelect.addEventListener('click', pickFolder);

// 缩放
els.reader.addEventListener('wheel', handleWheelZoom, { passive: false });
els.reader.addEventListener('dblclick', handleDoubleClick);

// ---- 键盘快捷键 ----
// PageUp / PageDown：滚动一个视口高度（保留阅读位置感）
// ArrowUp / ArrowDown：跳到上一张 / 下一张图（精准定位）
// Home / End：跳到首/末

// PageUp / PageDown：按住时按"连续滚屏"语义处理 (100ms起步、1.2s达到峰速 ~3000px/s)
// ArrowUp / ArrowDown：按住时按"连点"语义处理 — 每 ~120ms 跳一张
const HOLD_KEYS = new Set(['PageDown', 'PageUp', 'ArrowDown', 'ArrowUp']);
let holdKey = null;
let holdStartTime = 0;
let holdRaf = 0;
let holdLastTickAt = 0;
const ARROW_INTERVAL_MS = 120;  // 连点频率

function stopHold() {
  if (holdRaf) cancelAnimationFrame(holdRaf);
  holdRaf = 0;
  holdKey = null;
}

function directionFor(key) {
  return (key === 'PageDown' || key === 'ArrowDown') ? +1 : -1;
}

function startHold(key) {
  stopHold();
  holdKey = key;
  holdStartTime = performance.now();
  holdLastTickAt = 0;
  const dir = directionFor(key);
  const isArrow = key === 'ArrowDown' || key === 'ArrowUp';

  const tick = (now) => {
    if (holdKey !== key) return;
    const elapsed = now - holdStartTime;

    if (isArrow) {
      // 连点跳图:首个 120ms 不再触发(首次按下已跳一次),之后每 120ms 跳一张
      if (now - holdLastTickAt >= ARROW_INTERVAL_MS) {
        const next = Math.min(
          state.items.length - 1,
          Math.max(0, state.activeIdx + dir)
        );
        if (next !== state.activeIdx) {
          jumpTo(next);
        }
        holdLastTickAt = now;
      }
    } else {
      // 连续滚屏:100ms 起步 ease-out 到 ~3000px/s
      const ratio = Math.min(1, elapsed / 1200);
      const speed = 800 + 2200 * ratio;  // px/s
      const pxPerFrame = speed / 60;
      els.reader.scrollTop += dir * pxPerFrame;
    }
    holdRaf = requestAnimationFrame(tick);
  };
  holdRaf = requestAnimationFrame(tick);
}

function handleHoldKey(key) {
  const dir = directionFor(key);
  if (key === 'PageDown' || key === 'PageUp') {
    els.reader.scrollBy({ top: dir * els.reader.clientHeight * 0.9 });
  } else {
    // ↑/↓
    const next = Math.min(
      state.items.length - 1,
      Math.max(0, state.activeIdx + dir)
    );
    if (next !== state.activeIdx) jumpTo(next);
  }
  startHold(key);
}

window.addEventListener('keydown', (e) => {
  if (state.items.length === 0) return;
  const tag = (e.target && e.target.tagName) || '';
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;

  if (HOLD_KEYS.has(e.key)) {
    e.preventDefault();
    // e.repeat 时不再 trigger 跳转，只确保在滚动
    if (e.repeat) {
      if (holdKey !== e.key) startHold(e.key);
      return;
    }
    handleHoldKey(e.key);
    return;
  }

  if (e.key === 'ArrowLeft') {
    e.preventDefault();
    navigateSibling(-1);
    return;
  }
  if (e.key === 'ArrowRight') {
    e.preventDefault();
    navigateSibling(+1);
    return;
  }

  if (e.key === 'Home') {
    e.preventDefault();
    jumpTo(0);
  } else if (e.key === 'End') {
    e.preventDefault();
    jumpTo(state.items.length - 1);
  }
});

window.addEventListener('keyup', (e) => {
  if (holdKey === e.key) stopHold();
});
// 切焦点/失焦也停掉,避免持续滚动
window.addEventListener('blur', stopHold);

function jumpTo(i) {
  const block = document.getElementById(`img-${i}`);
  if (block) block.scrollIntoView({ behavior: 'auto', block: 'start' });
}

// 兄弟目录切换:dir=-1 找 prev(较小),=+1 找 next(较大)
async function navigateSibling(dir) {
  if (!state.folder) {
    toast('请先选择文件夹');
    return;
  }
  const { prev, next } = await window.api.listSiblings(state.folder);
  const target = dir < 0 ? prev : next;
  if (!target) {
    toast(dir < 0 ? '已经是最小的兄弟目录了' : '已经是最大的兄弟目录了');
    return;
  }
  await loadFolder(target.full);
  toast(`已切换到 ${target.name}`);
}

// 顶部短暂提示
let toastTimer = 0;
function toast(msg) {
  let host = document.getElementById('toast');
  if (!host) {
    host = document.createElement('div');
    host.id = 'toast';
    Object.assign(host.style, {
      position: 'fixed',
      top: '60px',
      left: '50%',
      transform: 'translateX(-50%)',
      background: 'rgba(0,0,0,0.85)',
      color: '#fff',
      padding: '8px 16px',
      borderRadius: '4px',
      fontSize: '13px',
      zIndex: 1000,
      pointerEvents: 'none',
      transition: 'opacity 0.25s',
    });
    document.body.appendChild(host);
  }
  host.textContent = msg;
  host.style.opacity = '1';
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    host.style.opacity = '0';
  }, 1500);
}

// 启动恢复:有记忆则加载,无则保持空状态
tryRestoreLastFolder();
