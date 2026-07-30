const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');

let win;

function getPrefsPath() {
  return path.join(app.getPath('userData'), 'prefs.json');
}

function readPrefs() {
  try {
    return JSON.parse(fs.readFileSync(getPrefsPath(), 'utf-8'));
  } catch {
    return {};
  }
}

function writePrefs(patch) {
  const cur = readPrefs();
  const next = { ...cur, ...patch };
  try {
    fs.mkdirSync(path.dirname(getPrefsPath()), { recursive: true });
    fs.writeFileSync(getPrefsPath(), JSON.stringify(next, null, 2));
  } catch {}
  return next;
}

// 失效检测:目录本身仍存在 → 用它;否则退到上一级目录(若上一级存在)
function resolveFolder(folder) {
  if (!folder) return null;
  if (fs.existsSync(folder) && fs.statSync(folder).isDirectory()) return folder;
  const parent = path.dirname(folder);
  if (parent && fs.existsSync(parent) && fs.statSync(parent).isDirectory()) return parent;
  return null;
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 900,
    backgroundColor: '#1f1f1f',
    title: '图片阅读器',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.loadFile('index.html');
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

// ---- IPC ----

ipcMain.handle('select-folder', async (_evt, defaultPath) => {
  const result = await dialog.showOpenDialog(win, {
    properties: ['openDirectory'],
    title: '选择图片文件夹',
    defaultPath: defaultPath || undefined,
  });
  if (result.canceled || !result.filePaths.length) return null;
  const picked = result.filePaths[0];
  writePrefs({ lastFolder: picked });
  return picked;
});

const SIBLING_NUM_RE = /^(\d+)/;

// 列出当前目录的父目录中所有数字命名的子目录,找到 prev/next(比当前小/大且最近的)
ipcMain.handle('list-siblings', async (_evt, folderPath) => {
  if (!folderPath) return { parent: null, current: null, siblings: [], prev: null, next: null };
  const parent = path.dirname(folderPath);
  const m = path.basename(folderPath).match(SIBLING_NUM_RE);
  const currentNum = m ? parseInt(m[1], 10) : null;

  let siblings = [];
  try {
    const entries = fs.readdirSync(parent, { withFileTypes: true });
    siblings = entries
      .filter(e => e.isDirectory() && SIBLING_NUM_RE.test(e.name))
      .map(e => {
        const mm = e.name.match(SIBLING_NUM_RE);
        return { name: e.name, num: parseInt(mm[1], 10), full: path.join(parent, e.name) };
      })
      .sort((a, b) => a.num - b.num);
  } catch {}

  let prev = null, next = null;
  if (currentNum !== null) {
    for (const s of siblings) {
      if (s.num < currentNum && (prev === null || s.num > prev.num)) prev = s;
    }
    for (const s of siblings) {
      if (s.num > currentNum && (next === null || s.num < next.num)) next = s;
    }
  }

  return { parent, current: folderPath, siblings, prev, next };
});

const IMG_RE = /\.(png|jpe?g|webp|gif|bmp)$/i;
const NUM_RE = /^(\d+)/;

ipcMain.handle('list-images', async (_evt, folderPath) => {
  if (!folderPath || !fs.existsSync(folderPath)) return { folder: folderPath, items: [] };
  const entries = fs.readdirSync(folderPath, { withFileTypes: true });
  const files = entries
    .filter(e => e.isFile() && IMG_RE.test(e.name))
    .map(e => e.name);

  const items = files
    .map(name => {
      const m = name.match(NUM_RE);
      const num = m ? parseInt(m[1], 10) : Number.MAX_SAFE_INTEGER;
      let sizeKB = 0;
      try {
        const st = fs.statSync(path.join(folderPath, name));
        sizeKB = Math.round(st.size / 1024);
      } catch (_) {}
      return { name, num, sizeKB, path: path.join(folderPath, name) };
    })
    .sort((a, b) => a.num - b.num || a.name.localeCompare(b.name));

  return { folder: folderPath, items };
});

// 启动时调用:返回上次记住的路径(若目录还存在),失败回退到上一级
ipcMain.handle('get-last-folder', async () => {
  const { lastFolder } = readPrefs();
  if (!lastFolder) return null;
  const resolved = resolveFolder(lastFolder);
  if (resolved && resolved !== lastFolder) {
    // 失效,降级到上一级,把记忆也更新一下
    writePrefs({ lastFolder: resolved });
  }
  return resolved;
});

// 清除记忆(供切换文件夹时显式调用,目前可选)
ipcMain.handle('forget-folder', async () => {
  writePrefs({ lastFolder: null });
  return true;
});

// 显式写入记忆(渲染层每次成功加载一个文件夹都调一下,确保 ←/→ 切换也会被记住)
ipcMain.handle('set-last-folder', async (_evt, p) => {
  if (!p) return false;
  writePrefs({ lastFolder: p });
  return true;
});

ipcMain.handle('read-image', async (_evt, filePath) => {
  try {
    const buf = fs.readFileSync(filePath);
    const ext = path.extname(filePath).slice(1).toLowerCase();
    const mime = ext === 'jpg' ? 'jpeg' : ext;
    return `data:image/${mime};base64,${buf.toString('base64')}`;
  } catch (e) {
    return null;
  }
});
