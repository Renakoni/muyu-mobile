# muyu-mobile

面向 **Android、iOS、原生鸿蒙** 的独立 Muya 编辑器内核实验。目标是维护一份可以跨三个系统使用的编辑引擎，并为每个系统提供一个能独立运行的最小接入示例。

唯一上游与首次导入来源都是 [marktext/marktext 的 `packages/muya`](https://github.com/marktext/marktext/tree/develop/packages/muya)。引擎沿用 **Muya** 的拼写，移动仓库名为 `muyu-mobile`。本实验独立构建、测试与演进，不依赖任何下游产品仓库。

**目前只有架构规划。** 还没有导入源码、构建示例或验证设备。

## 一份内核，三个客户端

```mermaid
flowchart TB
    A["Android 示例"] --> R["共用离线编辑页"]
    I["iOS 示例"] --> R
    H["原生鸿蒙示例"] --> R
    R --> M["移动编辑接口"]
    M --> U["Muya 内核"]
```

| 并行方向 | 客户端目录 | 编辑容器 |
| --- | --- | --- |
| Android | `clients/android/` | Android WebView |
| iOS | `clients/ios/` | WKWebView |
| 原生鸿蒙 | `clients/harmonyos/` | ArkWeb |

每个方向由一个 Codex 负责整条接入路径。三端同时开始，各自决定客户端内部的代码结构、实现顺序和验证方式，共同维护公共层。正式产品界面、文件管理和云同步留在各自的产品仓库。

最直观的验证是让三个客户端断网打开同一份样稿，输入中文、跨段选择、撤销重做，取回完整 Markdown，再销毁编辑器并从宿主拿到的副本恢复。用同一份编辑页和相同操作比较三端结果。

## 阅读入口

- [协作约定](AGENTS.md)说明英文 PR 与 Issue、跨平台依赖边界、测试取舍和本地缓存位置。
- [代码架构](docs/ARCHITECTURE.md)说明公共层、客户端、构建产物、通信和生命周期。
- [上游维护](docs/UPSTREAM.md)记录首次取材位置、独立构建边界和后续同步方式。

## 启动三个 Codex 会话

同一台电脑上，首次从本仓库根目录为每端建立一个工作树。已有工作树时直接打开对应目录。

```powershell
git worktree add -b client/android ../muyu-mobile-android main
git worktree add -b client/ios ../muyu-mobile-ios main
git worktree add -b client/harmonyos ../muyu-mobile-harmonyos main
```

在三个目录分别打开独立会话，复制对应的启动词。每端自行推进，结束时留下本地提交、运行方法和实测范围。缺少平台工具或设备时，继续完成能验证的部分，明确列出未验证的内容。

**首次启动时，只给任选的一个会话追加下面这段。** 另外两端先验证本地页面和系统通道，不重复导入上游。公共入口就绪后，另外两个 Codex 在各自干净的工作树执行 `git merge shared/editor`，共享同一份起始代码。

> 这次由你按 docs/UPSTREAM.md 从桌面 packages/muya 建立共用起点。上游源码单独提交，再实现最小公共入口。确认能构建离线页后，在最后一个公共提交上执行 `git branch shared/editor` 并告知我提交号。平台代码另行提交。

### Android · `muyu-mobile-android`

> 你负责 muyu-mobile 的 Android 客户端。先读 README.md 和 docs/ARCHITECTURE.md，在 clients/android/ 独立完成最小原生接入示例。用 Android WebView 加载共享离线页，重点验证中文输入、选区手柄、键盘遮挡和渲染进程重建。直接推进实现和验证，方案由你决定。

### iOS · `muyu-mobile-ios`

> 你负责 muyu-mobile 的 iOS 客户端。先读 README.md 和 docs/ARCHITECTURE.md，在 clients/ios/ 独立完成最小原生接入示例。用 WKWebView 加载共享离线页，重点验证中文组词、系统选区菜单、键盘安全区和内容进程重建。直接推进实现和验证，方案由你决定。

### 原生鸿蒙 · `muyu-mobile-harmonyos`

> 你负责 muyu-mobile 的原生鸿蒙客户端。先读 README.md 和 docs/ARCHITECTURE.md，在 clients/harmonyos/ 独立完成最小原生接入示例。用 ArkWeb 加载共享离线页，重点验证本地资源、双向消息、输入法避让和渲染进程重建。直接推进实现和验证，方案由你决定。
