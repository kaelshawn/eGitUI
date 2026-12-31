# eGitUI — Electron + libgit2 演示项目

基于 Electron、React、TypeScript、TailwindCSS、Zustand、RSuite 构建的简洁 Git 客户端。所有 Git 操作均由**主进程调用 C++ Native Addon（node-addon-api + CMake.js + libgit2）**完成，不依赖外部 `git` 命令行。

- GitHub 地址：https://github.com/kaelshawn/eGitUI
- 国内 Gitee 地址：https://gitee.com/carlininus/e-git-ui
- [English documentation](README.md)

## 功能

- 克隆远程仓库（HTTPS / SSH / 本地路径，支持认证、详细日志与可选递归克隆子模块；日志面板默认展开、自动滚动、可手动收起）
  - **断点续传**：克隆按分支分批下载并自动重试，失败后保留已下载对象，点击「继续下载（断点续传）」即可从断点恢复
  - **大仓库分片下载**：可选按提交历史深度分片拉取并持久化进度，适合数 GB 大仓库，中断后从上次分片继续
- 打开本地仓库、初始化新仓库（普通 / bare）
- 工作区状态查看、暂存 / 取消暂存 / 丢弃修改
- 提交（自动读取 git config，支持自定义作者）
- 推送（Push）、拉取（Fetch / Pull，支持 fast-forward 与自动合并）；libgit2 不调用系统 `git credential helper`，HTTPS 推送需要用户名与个人访问令牌（PAT），认证失败时自动弹出「远程仓库认证」窗口并显示完整错误详情，凭据仅保存在当前会话内存中。GitHub 若使用细粒度 PAT（`github_pat_...`）遇到 Git 操作 401（即使 REST API 可用），请改用带 `repo` 范围的经典 PAT 或 SSH 密钥；推送包含 `.github/workflows/` 的改动时，经典 PAT 还需额外勾选 `workflow` 权限。远端拒绝推送时会显示 `Push rejected` 及 Git 服务端返回的详细原因，不会误报成功；Windows vcpkg 构建的 libgit2 未启用 SSH，当前仅支持 HTTPS 远端
- 文件差异对比（工作区 / 暂存区 / 提交，逐行 hunk 展示）
- 分支管理（本地与远程分支列表、创建、切换、删除、添加远端）
- 分支迁出与合并工作流：
  - 迁出前分析工作区改动，弹窗列出改动文件并询问是否暂存到 Stash（暂存并切换 / 保留修改 / 丢弃修改）
  - 合并分析（fast-forward / normal / up-to-date）与 file-level 差异摘要
  - 冲突解决：采用当前分支 / 传入分支、手动编辑、调用外部合并工具（Beyond Compare、P4Merge、WinMerge、KDiff3、VS Code、自定义），支持继续或中止合并
  - Stash 列表管理（Save / Apply / Pop / Drop）
- 提交历史分支拓扑图：跨全部分支的提交 DAG、彩色分叉/合并连线、分支标签（已合并 / 未合并）、合并提交标记，支持「全部分支拓扑 / 仅当前分支」切换与点击提交查看 diff；默认高亮当前分支、其余分支置灰，可右键任意分支「高亮分支」使当前分支变暗；顶部分支标签区自动过滤 `refs/agents/`、`refs/notes/`、`refs/replace/`、`refs/stash` 等噪声 refs，默认单行横向滚动（约 42px），支持一键展开/收起或完全隐藏以释放历史列表高度
- 右键快捷操作：
  - 分支名称（侧栏分支树、拓扑图分支标签）：重命名分支、推送分支、高亮 / 取消高亮
  - 提交（拓扑图提交行）：从该提交创建新分支、优选（Cherry Pick）、重置到此提交（Soft / Mixed / Hard）
- 最近仓库记录
- 顶栏全局「Git 设置」：
  - 网络代理：自动检测 / 自定义 HTTP、HTTPS、SOCKS5 代理（含账号密码）/ 强制直连；对 Clone、Fetch、Pull、Push 与子模块拉取均生效，日志中自动隐藏代理密码
  - 冲突合并工具：选择 Beyond Compare、P4Merge、WinMerge、KDiff3、VS Code 或自定义工具，支持自动检测与参数模板
- 多语言切换：顶栏语言选择器支持 **中文 / English / Español**，覆盖主页、仓库工具栏、Changes、Diff、History、Branches、Checkout、Clone、Settings、右键菜单与操作提示；选择后即时生效并持久化到 `localStorage`（`egitui.locale`）
- 主题切换：顶栏提供 **亮色 / 暗色** 主题开关，基于 CSS 变量 + Tailwind 令牌映射 + RSuite `CustomProvider`，切换即时生效并持久化到 `localStorage`（`egitui.theme`），默认暗色
- 无边框窗口：隐藏 Electron 原生标题栏（`frame: false`），顶栏右侧自绘最小化 / 最大化（还原）/ 关闭按钮，双击顶栏空白处可切换最大化；点击界面空白区域可拖动窗口，按钮、输入框、列表行、弹窗等交互元素自动排除拖动区域

## 界面截图

### 首页 — 暗色主题
![eGitUI 首页暗色主题](screenshots/demo-home-dark.png)

### 首页 — 亮色主题
![eGitUI 首页亮色主题](screenshots/demo-home-light.png)

### 仓库 — 文件改动
![eGitUI 仓库改动视图](screenshots/demo-repo-changes.png)

### 仓库 — 提交历史拓扑图
![eGitUI 提交历史分支拓扑图](screenshots/demo-repo-history.png)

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

异步网络操作（clone / fetch / pull / push）使用 `Napi::AsyncWorker` 在 libuv 线程池执行，并通过 `Napi::ThreadSafeFunction` 将进度回调发回界面。主进程对异步操作设有「无进展超时」与「最长运行时间」保护（默认 fetch/pull/push 无进展 60 秒、上限 30 分钟；clone 无进展 180 秒、上限 6 小时），超时会自动中止界面等待并提示检查网络/代理，可通过环境变量 `EGITUI_NETWORK_STALL_MS`、`EGITUI_NETWORK_MAX_MS`、`EGITUI_CLONE_STALL_MS`、`EGITUI_CLONE_MAX_MS` 调整。

> Windows 中文系统的终端默认使用 GBK 代码页，会把 UTF-8 的日志显示成乱码。`npm run dev` / `npm run start` 已自动执行 `chcp 65001`；若在 PowerShell 中直接运行，可执行 `[Console]::OutputEncoding = [Text.Encoding]::UTF8`。`electron-log` 写入的 `main.log` 始终是 UTF-8。

## 构建与运行

```bash
npm install
npm run build:addons   # 使用 CMake.js + vcpkg 编译 git-helper.node
npm run dev            # 启动开发模式
npm run build          # TypeScript 检查 + 打包渲染进程/主进程
npm run build:win      # 生成 Windows 安装包
```

> 原生插件产物位于 `addons/bin/Release/`（开发）及 `resources/addons/`（打包），包含 `git-helper.node`、`git2.dll`、`pcre.dll`、`z.dll`。
