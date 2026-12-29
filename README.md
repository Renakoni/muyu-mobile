# muyu-mobile

面向 **Android、iOS、原生鸿蒙** 的共享 Markdown 编辑内核。三个系统使用同一份离线编辑页。宿主负责接入系统输入法、文件和生命周期。

唯一上游与首次导入来源都是 [marktext/marktext 的 `packages/muya`](https://github.com/marktext/marktext/tree/develop/packages/muya)。引擎沿用 **Muya** 的拼写，移动仓库名为 `muyu-mobile`。内核独立构建和测试，不依赖下游产品仓库。

**接入方式**　通过[协议 1](docs/PROTOCOL.md)连接编辑、阅读和源码模式，处理工具栏、搜索、目录、图片、导出和修订快照。宿主从 `ready.commands` 获取当前包的能力。浏览器回归覆盖共用行为，输入法与系统集成仍需各端验证。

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

## 公共起点

三个客户端直接使用同一份 `dist/editor/`。目录内包含入口 HTML、所有本地资源、许可和带文件摘要的 `manifest.json`。用本地资源映射装载 `index.html`，按[公共入口约定](docs/ARCHITECTURE.md#公共接口如何接起来)连接宿主。调试时装载 `index.html?demo` 可以直接编辑[共用样稿](fixtures/roundtrip.md)。

从新检出构建时使用 Node.js 22.12 或更高版本、pnpm 10.33.4。在仓库根目录执行 `pnpm install --frozen-lockfile`、`pnpm build`。离线页使用 ES 模块，浏览器预览可用 `pnpm -C packages/mobile exec vite preview`，通过本机预览地址访问。

- `pnpm typecheck` 先生成 Muya 的公开类型，再检查移动层。
- `pnpm benchmark dist/editor short handoff` 在已构建的离线页上测首改和尾搜，见[长文档测量](docs/LONG_DOCUMENTS.md)。
- `pnpm test` 重新构建并用 Chromium 和 WebKit 测试产物。初次运行需准备浏览器，可用 `pnpm -C packages/mobile exec playwright install chromium webkit`。下载前把 `PLAYWRIGHT_BROWSERS_PATH` 设为本地缓存目录，执行测试时保持相同设置。
- `pnpm test:muya` 运行上游内核单测。规范与行内用例分别使用 `pnpm -C packages/muya test:spec` 和 `pnpm -C packages/muya test:inline-spec`。
- `pnpm archive` 使用 Python 3 标准库校验刚刚测过的 `dist/editor/`，生成 `dist/muyu-editor-<version>.zip` 和对应的 `.zip.sha256`。入口位于归档根目录，分发时保留 `licenses/`。宿主固定 ZIP 的 SHA-256，替换版本时一起更新摘要。详见[离线包和协议样例](docs/PROTOCOL.md)。

## 启动三个 Codex 会话

在三个工作树分别打开独立会话，复制对应的启动词。共用起点已经就绪，无需再次导入上游。各端均可直接修正核心逻辑。仅将确认影响原版 MarkText、准备向上游提交的问题按[上游提报规范](docs/UPSTREAM.md#上游提报规范)写入 `docs/upsream_issue/`。移动端适配问题留在相关提交或交接说明中。交接时留下本地提交、运行方法和实测范围。

### Android · `muyu-mobile-android`

> 你负责 muyu-mobile 的 Android 客户端。先读 AGENTS.md、README.md 和 docs/ARCHITECTURE.md，在 clients/android/ 独立完成最小原生接入示例。用 Android WebView 加载共享离线页，重点验证中文输入、选区手柄、键盘遮挡和渲染进程重建。直接推进实现和验证，方案由你决定。

### iOS · `muyu-mobile-ios`

> 你负责 muyu-mobile 的 iOS 客户端。先读 AGENTS.md、README.md 和 docs/ARCHITECTURE.md，在 clients/ios/ 独立完成最小原生接入示例。用 WKWebView 加载共享离线页，重点验证中文组词、系统选区菜单、键盘安全区和内容进程重建。直接推进实现和验证，方案由你决定。

### 原生鸿蒙 · `muyu-mobile-harmonyos`

> 你负责 muyu-mobile 的原生鸿蒙客户端。先读 AGENTS.md、README.md 和 docs/ARCHITECTURE.md，在 clients/harmonyos/ 独立完成最小原生接入示例。用 ArkWeb 加载共享离线页，重点验证本地资源、双向消息、输入法避让和渲染进程重建。直接推进实现和验证，方案由你决定。
