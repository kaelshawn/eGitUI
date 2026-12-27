# eGitUI — Electron + libgit2 演示项目

基于 Electron、React、TypeScript、TailwindCSS、Zustand、RSuite 构建的简洁 Git 客户端。所有 Git 操作均由**主进程调用 C++ Native Addon（node-addon-api + CMake.js + libgit2）**完成，不依赖外部 `git` 命令行。

## 功能

- 克隆远程仓库（HTTPS / SSH / 本地路径，支持认证与进度回调）
- 打开本地仓库、初始化新仓库（普通 / bare）
- 工作区状态查看、暂存 / 取消暂存 / 丢弃修改
- 提交（自动读取 git config，支持自定义作者）
- 推送（Push）、拉取（Fetch / Pull，支持 fast-forward 与自动合并）
- 文件差异对比（工作区 / 暂存区 / 提交，逐行 hunk 展示）
- 分支管理（本地与远程分支列表、创建、切换、删除、添加远端）
- 分支迁出与合并工作流：
  - 迁出前分析工作区改动，弹窗列出改动文件并询问是否暂存到 Stash（暂存并切换 / 保留修改 / 丢弃修改）
  - 合并分析（fast-forward / normal / up-to-date）与 file-level 差异摘要
  - 冲突解决：采用当前分支 / 传入分支、手动编辑、调用外部合并工具（Beyond Compare、P4Merge、WinMerge、KDiff3、VS Code、自定义），支持继续或中止合并
  - Stash 列表管理（Save / Apply / Pop / Drop）
- 提交历史与提交差异查看、最近仓库记录

## 架构

```
Renderer (React + Zustand + RSuite + Tailwind)
   │  window.api.git(method, args)
   ▼
Preload (contextBridge)
   │  ipcRenderer.invoke('git:invoke')
   ▼
Main Process (src/main/index.ts + git-bridge.ts)
   │  require('git-helper.node')
   ▼
C++ Addon (src/addons/GitAddonAPI.cpp + GitAddonCore.cpp)
   │  libgit2 1.9.4
   ▼
.git repository
```

异步网络操作（clone / fetch / pull / push）使用 `Napi::AsyncWorker` 在 libuv 线程池执行，并通过 `Napi::ThreadSafeFunction` 将进度回调发回界面。

## 构建与运行

```bash
npm install
npm run build:addons   # 使用 CMake.js + vcpkg 编译 git-helper.node
npm run dev            # 启动开发模式
npm run build          # TypeScript 检查 + 打包渲染进程/主进程
npm run build:win      # 生成 Windows 安装包
```

> 原生插件产物位于 `addons/bin/Release/`（开发）及 `resources/addons/`（打包），包含 `git-helper.node`、`git2.dll`、`pcre.dll`、`z.dll`。
