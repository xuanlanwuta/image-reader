# 图片阅读器 (image-reader)

本地竖排图片阅读器 —— 快速浏览本地图片合集（如漫画、套图），支持按键翻页、缩放、文件夹切换。

## 功能

- **竖排拼接**：文件夹内所有图片按文件名数字顺序（`0.png` → `1.png` → …）从上到下自然拼接
- **左侧文件列表**：点击文件名跳转到对应图片，滚动时自动高亮当前图片
- **按键翻页**：
  - `PageUp` / `PageDown` —— 翻屏滚动
  - `↑` / `↓` —— 跳上一张/下一张图
  - `←` / `→` —— 切换到兄弟数字文件夹（如 1225495 ↔ 1225500）
  - `Home` / `End` —— 跳到第一张/最后一张
  - 按键按住不放可连续触发
- **缩放**：
  - `Ctrl + 滚轮` —— 放大/缩小（50% ~ 300%）
  - 双击图片 —— 复位到 100%
- **记住上次文件夹**：关闭后重新打开自动进入之前浏览的文件夹
- **原生选文件夹**：点击「选择文件夹」按钮弹出 Windows 目录选择对话框

## 截图

![image](https://github.com/user-attachments/assets/placeholder)

## 快速开始

```bash
git clone https://github.com/xuanlanwuta/image-reader.git
cd image-reader
npm install
npm start
```

> ⚠️ 注意：`npm install` 会自动下载 Electron 二进制（约 140MB），首次安装需要联网，速度取决于网络环境。
> 国内用户如果下载失败，可尝试设置镜像源后再执行 `npm install`：
> ```bash
> $env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"
> npm install
> ```

## 打包成安装包

用 electron-builder 打包成 Windows 安装程序（.exe）：

```bash
npm install electron-builder --save-dev
npm run build
```

打包完成后，安装包在 `dist/` 目录下（如 `dist/图片阅读器 Setup 1.0.0.exe`），双击即可安装。

### 仅生成免安装目录

```bash
npm run build:dir
```

生成 `dist/win-unpacked/` 目录，双击 `图片阅读器.exe` 即可运行。

## 项目结构

```
image-reader/
├─ main.js         Electron 主进程（窗口、IPC、持久化）
├─ preload.js      安全桥
├─ index.html      阅读器 UI
├─ style.css       深色布局 + 自然拼接
├─ app.js          渲染层逻辑（缩放、键盘、导航）
├─ package.json    项目配置 + 打包配置
└─ .gitignore
```

## 技术栈

- [Electron](https://www.electronjs.org/) —— 桌面应用框架
- 原生 HTML/CSS/JS —— 无额外前端框架
- [electron-builder](https://www.electron.build/) —— 打包工具
