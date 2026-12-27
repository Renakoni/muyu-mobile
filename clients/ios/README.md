# Muya · iOS 离线示例

Swift 和 UIKit 宿主用一个 WKWebView 打开[共用样稿](../../fixtures/roundtrip.md)。运行时无需服务器。编辑后点「原文」检查全文，点「重开」验证旧实例关闭及新实例恢复。键盘图标请求聚焦，轻点正文也能开始输入。左右箭头调用 Muya 的撤销、重做。

## 在 Mac 上运行

建议使用 Xcode 16 或更高版本，目标为 iPhone 和 iPad，最低 iOS 17.4。主编辑脚本需要 [WebKit 16.4 支持的正则后行断言](https://webkit.org/blog/13966/webkit-features-in-safari-16-4/)，离线包中的 Mermaid 用例图还会调用 [WebKit 17.4 加入的 `Object.groupBy`](https://webkit.org/blog/15063/webkit-features-in-safari-17-4/)。

从仓库根目录执行。构建公共包需要 Node.js 22.12+ 和 pnpm 10.33.4。已有对应版本的 `dist/editor/` 时可以直接打开工程。

```sh
mkdir -p .cache/tmp
export TMPDIR="$PWD/.cache/tmp" TMP="$PWD/.cache/tmp" TEMP="$PWD/.cache/tmp"
export npm_config_cache="$PWD/.cache/npm"
pnpm install --frozen-lockfile
pnpm build
open clients/ios/Muyu.xcodeproj
```

选择共享方案 **Muyu** 和 iOS 模拟器，按 ⌘R。真机运行时在 Signing & Capabilities 中选择自己的开发团队及可用的 Bundle ID。工程直接打包 `../../dist/editor/` 整个目录、`../../fixtures/roundtrip.md` 和 [HostPort.js](Muyu/HostPort.js)。修改公共源码后先重新运行 `pnpm build`，再构建应用。

## 接入和故障处理

- [EditorSchemeHandler](Muyu/EditorSchemeHandler.swift) 用 `muyu://editor/index.html` 装载 ES 模块。仅响应清单内入口和静态资源的 GET 请求，按文件校验 SHA-256 和 MIME 类型。许可文件随包分发。停止的请求不会继续向 WebKit 回调。
- [EditorBridge](Muyu/EditorBridge.swift) 只允许首次主框架导航，核对发送消息的视图、页面地址和来源。脚本在主框架等待 `muyu-ready`，通过 [协议 1](../../docs/ARCHITECTURE.md#公共接口如何接起来) 交换 JSON 字符串。正文作为 `callAsyncJavaScript` 的参数传入。外部导航被拒绝，远程资源受共用页 CSP 限制。
- [EditorViewController](Muyu/EditorViewController.swift) 保留 WebKit 的文本手势和系统菜单。两侧和顶部按安全区布局，底部跟随 [UIKeyboardLayoutGuide](https://developer.apple.com/documentation/uikit/adjusting-your-layout-with-keyboard-layout-guide)，不再向页面注入键盘高度。iPad 浮动键盘使用系统默认行为。
- [EditorSession](Muyu/Host/EditorSession.swift) 按实例和请求编号接收响应。组词时暂停宿主命令与交接。正文变化后约 350 毫秒取一次完整快照，持续输入期间也会取样。失去活动状态时尽力取样。「内存副本 · rN」中的版本号只对当前实例有效。
- 「重开」先取新快照，再带同一修订号请求关闭。只有收到关闭确认才替换视图。组词、修订过期和取样失败时保留旧页。前台等待响应超过 15 秒时，普通操作允许重试，打开或关闭结果不确定时显示最近副本。
- 内容进程退出后废弃旧通道，从最近副本重建。后台退出时延迟到前台。恢复后还未收到新的已编辑副本就再次退出，或离线页启动失败时，显示可选择、复制的只读 Markdown 和「重试」。

**副本仅保存在应用内存中。** 未交给宿主的输入可能丢失，包括组词中的文字。重建不保留选区、滚动位置或撤销历史。应用进程重新启动时从样稿开始。

## 自动验证

在 Mac 上按 ⌘U 运行 `MuyuTests`，也可以从仓库根目录执行以下命令。用 `xcrun simctl list devices available` 查找已安装的模拟器，并将其 UDID 填入环境变量 `SIMULATOR_UDID`。

```sh
xcodebuild -project clients/ios/Muyu.xcodeproj -scheme Muyu \
  -destination 'generic/platform=iOS Simulator' -derivedDataPath "$PWD/.cache/ios-derived" \
  CODE_SIGNING_ALLOWED=NO build
xcodebuild -project clients/ios/Muyu.xcodeproj -scheme Muyu \
  -destination "platform=iOS Simulator,id=$SIMULATOR_UDID" \
  -derivedDataPath "$PWD/.cache/ios-derived" test
```

[应用内测试](MuyuTests/EditorWebViewTests.swift) 在宿主进程核对资源哈希，打印清单摘要供三端比对，并检查首行标题的输入焦点和光标高度、跨段选区、中文插入、自动取样、重开和后台恢复。测试模拟组词事件与进程退出回调，仍需下面的系统实测。

无需 Apple SDK 即可单独运行 [Swift 宿主测试](MuyuTests/Host/) 和浏览器测试。下载浏览器前先设置缓存目录。

```sh
swift test --package-path clients/ios --scratch-path "$PWD/.cache/ios-swift" \
  --cache-path "$PWD/.cache/ios-cache"
export PLAYWRIGHT_BROWSERS_PATH="$PWD/.cache/playwright"
pnpm -C packages/mobile exec playwright install chromium webkit
pnpm typecheck
pnpm test
PLAYWRIGHT_USE_BUNDLED_CHROMIUM=1 pnpm -C packages/muya/e2e exec playwright test \
  beforeinput-blocks cross-block-enter paste-cross-block paragraph-and-headings editing.selection.spec.ts \
  --project=webkit --project=chromium --workers=2
```

## 本次验证范围

Windows 构建的公共源码对应 `56d74d6`，协议版本为 1，`dist/editor/manifest.json` 中的 `digest` 为 `ec7f1d7bf8b7d85bfcb20dda9bb45f1178d7cdbf91f34f13e327fb304c703297`。此值供比对这一次的产物，后续构建以随包清单为准。

### 公共层和浏览器

- **Windows** 上通过内核和公共接口类型检查、Chromium 与 WebKit 的 12 项离线页测试。缩小视口的测试曾在 WebKit 等待动画帧时超时，按原时限单独重复 3 次及重跑全套均通过。
- **Muya 测试**　5,070 项内核单测、1,347 项规范测试和 1,011 项行内语法测试通过。单测使用 `pnpm -C packages/muya test --pool=threads --maxWorkers=2 --testTimeout=30000`。默认 5 秒下，`diagramLanguage.spec.ts` 偶发超时，原始基线也能复现。该文件单独按默认时限运行，8 项均通过。
- **浏览器回归**　选取输入、剪贴板、选区、标题和历史相关的 128 项用例，123 项通过。两项 macOS 专属的 Ctrl+Y 测试和三项依赖 Chromium 调试协议的 WebKit 测试按原有条件跳过。上面的 Playwright 命令可快速复测这次改动的主要路径。
- **静态检查**　新增的 Muya 浏览器测试使用内核生成的公开声明检查通过。额外对整个 `packages/muya/e2e` 运行 `tsc --noEmit` 时有 138 条诊断。改动涉及的内核文件中，`format.ts` 第 68、1207 行的两条正则警告使 ESLint 的零警告检查失败。两项结果均与开发前的 `3a42182` 逐条一致。
- **系统编辑命令**　[输入回归](../../packages/muya/e2e/tests/editing/beforeinput-blocks.spec.ts)用 WebKit 编辑命令、Chromium 合成事件复现缺少 `keydown` 时的分段、软换行、段落合并和系统撤销重做。修复在 Muya 内部，三端协议不变。尚无原版 MarkText 复现证据，按[上游约定](../../docs/UPSTREAM.md#上游提报规范)留在本仓记录。
- **聚焦**　WebKitGTK 设置光标后键盘焦点仍可能停在页面主体。Muya 现在显式聚焦编辑区，且不触发额外滚动。用宿主命令聚焦共用样稿的首行再组词，得到 `# 新雨后散步`，撤销、重做和重开均保留标题。
- **跨段选区**　恢复焦点时复用 Muya 的选区恢复逻辑。Chromium、WebKit 和 WebKitGTK 均验证了正反向选区在切到外部输入框再返回后保持原来的两端。原版复现见[英文上游草稿](../../docs/upsream_issue/refocus-cross-block-selection.md)，回归用例见[选区测试](../../packages/muya/e2e/tests/editing/selection.spec.ts)。
- **跨段粘贴** 的撤销问题已在原版 Muya 复现，见[英文上游草稿](../../docs/upsream_issue/cross-block-paste-undo.md)。[针对性测试](../../packages/muya/e2e/tests/editing/paste-cross-block.spec.ts)检查一次撤销还原原始选区，以及异步粘贴期间移动选区不会再删除旧范围。
- **段内软换行**　替换选区后，光标收拢在换行符后，避免下次输入覆盖未选中的文字。原版 Muya 上的复现见[英文上游草稿](../../docs/upsream_issue/soft-break-selection.md)，回归用例在[段落测试](../../packages/muya/e2e/tests/typing/paragraph-and-headings.spec.ts)。
- **跨段软换行**　[上游 PR #4735](https://github.com/marktext/marktext/pull/4735) 已记录 Shift+Enter 在跨段选区上只执行删除的行为。本仓把按键交给合并后的段落处理。[Shift+Enter](../../packages/muya/e2e/tests/editing/cross-block-enter.spec.ts) 与 `insertLineBreak` 都会留下一个软换行。在 WebKitGTK 中正反向选择两个段落，分别用按键和编辑命令替换选区，再撤销、重做、组词和重开，四种组合的全文一致。

### Swift 宿主和 WebKitGTK

- **WSL** 下用 Swift 6.2.4 跑过 7 项宿主测试，解析了设备和模拟器目标的 Swift 源码，并检查 Xcode 工程及共享方案引用。清单中 789 个文件均通过哈希核对，Swift 可映射 784 个页面资源，其余 5 个为许可文件。
- **WebKitGTK 2.52.6** 的临时验证程序用同一离线包、HostPort 脚本和 Swift 会话跑过跨段选区取样、复制、剪切、粘贴、重开、终止内容进程和恢复。视口从 760 缩至 372 像素时，末行及回车后的空行均可见。通过 GTK 输入法接口驱动 `ni → nihao → 你好`、取消、软换行后组词和双向跨段替换。这个环境没有 UIKit 和 iOS 系统键盘。
- **重复重开**　在 WebKitGTK 中从样稿开始，连续完成 12 轮中文和表情插入、撤销、重做、快照和确认关闭。13 个页面的实例标识各不相同，迟到的旧实例消息被忽略，最后一次重开的 Markdown 与预期逐字一致。
- **离线引用**　在 WebKitGTK 中打开带外部链接和图片引用的文稿，两个地址都指向测试用回环服务。点击链接后页面地址未变，图片被 `img-src` 策略拦截且显示加载失败。服务收到 0 个请求，全文快照保留了两个引用。
- **按需加载**　在 WebKitGTK 中同时打开 Mermaid 饼图、流程图和用例图，三者均生成 SVG。仅在测试环境移除 `Object.groupBy` 后，用例图代码 `usecase-beta` 换行接 `actor Alice` 报错，Markdown 仍可编辑。上述对照用于选择部署版本，仍需在最低版本的系统上测试。
- **跨段组词** 时观察到 WebKit 先发 `deleteByComposition`，在 `compositionstart` 前已折叠选区。公共会话从预删除起标记组词，Muya 将预删除与候选提交放在同一次撤销里。用[离线页回归](../../packages/mobile/tests/editor.spec.ts)检查初始删除不被当成可交接文稿，等待选词后一次撤销还原两段和原选区。
- **取消组词**　在 WebKitGTK 上，光标处取消不改变原文。若先在「春江花月夜」中反向选中「江花」，再组词并取消，普通可编辑区和 Muya 都留下「春月夜」。Muya 可一次撤销还原原文。空提交和清空预编辑文本两种方式都验证过。

## Apple 平台待验

当前 Windows 环境缺少 Xcode、Apple SDK、模拟器和真机。尚未完成上述应用编译、签名及应用内 XCTest。真机记录机型、iOS 版本、输入法和清单摘要，并逐项比对正文与「原文」。

Debug 构建启用 [Safari 网页检查器](https://developer.apple.com/documentation/webkit/wkwebview/isinspectable)。在设备上开启网页检查器后，可从 Mac 的 Safari「开发」菜单选择对应页面，观察 `beforeinput`、`compositionstart`、`compositionend` 的顺序与 `visualViewport` 的变化。Release 构建沿用系统默认设置。

| 场景 | 操作和验收 |
| --- | --- |
| 断网和导航 | 飞行模式冷启动，样稿含标题、列表、引用和表情。输入带外链和远程图片的 Markdown，确认不离开本页且原始引用保留。 |
| 首次聚焦 | 冷启动后直接点键盘图标，检查键盘和光标。用拼音选「新」，确认原文首行是 `# 新雨后散步`。再试轻点正文输入。 |
| 中文组词 | 系统拼音依次输入 `ni`、`nihao`，分别取消和选「你好」，试试连续选词、行尾换行和中途切后台。候选期间不能重开，确认后正文只出现一次，不重复末字，取消不写入拼音。先选中一段文字再取消，记录系统是否删除选区，若删除应能一次撤销还原。 |
| 系统选区 | 长按并双向拖动手柄跨段选择，等待自动取样，核对高亮范围和菜单，再复制、剪切、粘贴。跨段选中后用拼音选词或粘贴文本替换，一次撤销应还原原文和选区。分别核对系统与宿主撤销、重做的结果。 |
| 键盘和安全区 | 在末段输入，旋转、交互收键盘，切换外接键盘和 iPad 分屏、浮动键盘。检查光标可达，停靠键盘和底部指示条不挡字，收起后无双重留白。跨两个普通段落选中文字，外接键盘按 Shift+Enter，再用拼音选词。检查原文只有一个换行，选区两侧文字保留。 |
| 生命周期 | 多次「重开」后对比全文。前后台切换时保留活动文稿。模拟器上仅终止本应用的 WebContent 子进程，核对最近副本与丢失风险提示，连续退出应进入只读重试。 |
