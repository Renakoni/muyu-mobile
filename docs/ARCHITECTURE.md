# 代码架构

[项目定位](../README.md) · [上游维护](UPSTREAM.md)

**一个共享的编辑器，三个独立的客户端。** 共用代码决定文稿如何编辑，客户端决定编辑器如何在本系统运行。三端都从同一份上游 Muya 开始。实验保留 TypeScript 与 DOM 编辑面，先验证它在三个系统 Web 容器里的能力和局限。

## 目录和依赖关系

下面列出公共代码和三个客户端的预留位置。客户端内部的工程结构由各端自行决定。

```text
muyu-mobile/
├─ packages/
│  ├─ muya/           上游 packages/muya，保留原来的源码和测试结构
│  └─ mobile/         移动编辑接口、公共消息定义和最小离线编辑页
├─ clients/
│  ├─ android/        Android 原生示例与 WebView 适配
│  ├─ ios/            iOS 原生示例与 WKWebView 适配
│  └─ harmonyos/      原生鸿蒙示例与 ArkWeb 适配
├─ fixtures/          三端共用的独立 Markdown 样稿与预期
├─ docs/              架构与上游记录
└─ dist/editor/       构建生成的离线资源，不作为源码维护
```

**源码依赖只有一个方向**　`packages/mobile` 调用 `packages/muya` 的公开入口。内核不导入移动层，二者都不导入客户端代码。三个客户端各自消费构建产物，没有互相引用，也不需要安装另外两个平台的工具链。

## 两个公共包

### `packages/muya` 负责编辑本身

以 [上游公开入口](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya/src/index.ts) 为边界。Markdown 解析与序列化、块模型、富文本渲染、选区、撤销重做和编辑事务都留在这里。通用编辑错误在这里修复。尽量保持上游目录与 API，方便吸收后续变更。

移动会话在创建 Muya 时开启 `preserveSource`。此时 `getMarkdown()` 在打开、源码交接和恢复到这些历史位置时返回原文。首次富文本修改后按模型序列化。原文只关联对应的模型版本和撤销记录，连续输入不逐次保存全文。默认使用 Muya 的其他调用方仍按模型序列化。

仅空行或行尾变化也可能需要一次撤销。开启 `preserveSource` 后，`replaceContent` 会为这类源码变化记录 `operation: null` 与对应的 `markdown`，恢复时发送 `json-change`，其 `op` 为 `null` 且 `sourceOnly` 为真。常规输入合并成空操作时不产生这类记录。序列化历史的调用方应将它与对应文稿一起保管。

### `packages/mobile` 负责把内核交给宿主

同一个包内有两个职责，初期无需单独拆包。

- **编辑会话**封装 Muya 的创建、命令、输入状态、全文快照与销毁。它接受 DOM 容器和普通数据，不感知 Android、iOS 或鸿蒙。可直接在浏览器里验证。
- **离线编辑页**提供挂载点、公共样式和资源，负责把宿主消息转换成会话调用。编辑页不理解平台的文件路径、权限模型或业务界面。

两者分开后，可以在普通网页里直接复现编辑问题，也可以在原生示例里验证容器差异。客户端通过公共接口操作文稿，不直接修改 DOM 或编辑树。

移动页用 `Muya.init({ focus: false, progressive: true })` 打开文稿。Muya 默认保持同步初始化。分批模式先建立完整的 Markdown 模型，视图保留待显示的后续块。前面增删了块，后续块仍可按原顺序追加。目录读取待显示的标题，创建对应视图时继承标识。需要等待视图的调用可取 `Muya.pendingMount`，已完成时值为 `null`，否则 Promise 在完成时返回 `true`，取消时返回 `false`。替换文稿和销毁实例会取消旧的帧回调。三端使用同一套[长文回归与测量方法](LONG_DOCUMENTS.md)。

## 三个客户端

每个客户端包含一个小型原生窗口，只在编辑区使用系统 Web 容器。平台语言和装载方式是建议，具体实现由对应 Codex 决定。

| 客户端 | 建议起点 | 适配关注点 |
| --- | --- | --- |
| Android | Kotlin、[WebViewAssetLoader](https://developer.android.com/reference/androidx/webkit/WebViewAssetLoader)、[WebView 消息通道](https://developer.android.com/develop/ui/views/layout/webapps/native-api-access-jsbridge) | WebView 提供方差异、输入法与系统选区、返回键、[渲染进程退出](https://developer.android.com/develop/ui/views/layout/webapps/handle-termination) |
| iOS | Swift、WKWebView、[WKScriptMessageHandler](https://developer.apple.com/documentation/webkit/wkscriptmessagehandler) | [消息来源与主框架](https://developer.apple.com/documentation/webkit/wkframeinfo)、系统标记文本、选区菜单、安全区、[内容进程终止](https://developer.apple.com/documentation/webkit/wknavigationdelegate/webviewwebcontentprocessdidterminate%28_%3A%29) |
| 原生鸿蒙 | ArkTS、ArkUI、[ArkWeb 本地资源](https://developer.huawei.com/consumer/cn/doc/HarmonyOS-references/arkts-basic-components-web/) | [可信消息通道](https://developer.huawei.com/consumer/cn/doc/doccenter-app-security/bpta-arkweb-component-security/)、资源映射、键盘避让、[渲染进程退出](https://developer.huawei.com/consumer/cn/doc/harmonyos-references/arkts-basic-components-web-events/) |

宿主负责系统手势、可视区域、权限和外部能力，编辑页负责内容内的光标与滚动。键盘弹起时先约定可视区域和坐标单位，避免两边同时移动页面。剪贴板、图片或链接需要系统能力时，由宿主处理或明确拒绝。正文始终保留原始 Markdown 引用。

## 公共接口如何接起来

平台特有的脚本和原生桥接代码放在对应客户端。客户端把系统消息机制适配为双向通道。[公共入口](../packages/mobile/src/index.ts)与[编辑会话](../packages/mobile/src/session.ts)供三端共用。

```ts
// 从公共编辑页看，宿主只需要提供一个双向通道。
interface HostPort {
  send(message: string): void
  listen(receive: (message: string) => void): () => void
}

// 编辑会话交给宿主的正文副本。
interface Snapshot {
  markdown: string
  revision: number
  pendingComposition: boolean
}

// 公共入口绑定页面和通道，返回清理函数。
declare function mount(root: HTMLElement, port: HostPort): () => void
```

```text
原生宿主 ⇄ 本端通道适配 ⇄ HostPort ⇄ 公共编辑页 ⇄ 编辑会话 ⇄ Muya
          客户端负责                 packages/mobile        packages/muya
```

**连接**　客户端装载可信的本地编辑页，在主框架调用 `window.muyu.mount(port)`。如果脚本尚未就绪，先监听一次 `muyu-ready` 事件。适配代码负责校验页面来源和主框架，拦截不受信的导航。不要授予任意页面访问通道的权限。

**协议 1**　页面通过 `port.send` 发出 JSON 字符串，宿主把请求字符串交给 `port.listen` 注册的回调。页面首先发送 `ready`，带 `protocol`、本次随机分配的 `instanceId` 和支持的 `commands`。宿主核对版本后原样带回前两个字段，并为每个请求分配递增正整数 `requestId`。不要把正文拼成脚本。

| 请求的 `type` | 附加字段 | 页面行为 |
| --- | --- | --- |
| `open` | `markdown` 字符串 | 每次挂载只打开一份文稿 |
| `command` | 从 `ready.commands` 获取可用命令，参数与 `command` 同层 | 在活动会话执行[编辑、模式、搜索、大纲、图片和导出操作](PROTOCOL.md#工具栏)，按请求号匹配响应 |
| `snapshot` | 无 | 取得完整 `markdown`、`revision` 和 `pendingComposition` |
| `close` | 宿主已接收快照的 `revision` | 组合中或修订过期时拒绝关闭，成功后释放监听和实例 |

例如收到 `ready` 后，首次打开文稿的请求如下。实际使用时替换实例标识。

```json
{"protocol":1,"instanceId":"from-ready","requestId":1,"type":"open","markdown":"# 春天\n\n你好，世界。"}
```

请求结果为 `result` 或带 `code` 的 `error`。有效请求的响应带相同 `requestId`。页面另发 `changed` 通知，只有修订和组合状态，不含正文。旧实例消息会被忽略，宿主也要按实例丢弃迟到响应。关闭后可以重新挂载。返回的清理函数仅用于强制解绑，正常交接应使用 `snapshot` 与 `close`。

**交接**　依照 [Muya 事务接口](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya/README.md) 刷新已提交操作，再取完整 Markdown。系统输入法仍在组词时保留组合状态，不能把刷新队列当成输入完成。最终交接要等组合结束，并确认取样期间没有换实例或新修改。超时和失败不能伪装成空稿。

**重建**　正文编辑期间，Muya 持有活动状态，宿主持有最近一次成功接收的快照。正常销毁时解除监听并释放资源。渲染进程退出时由宿主废弃通道，新建实例后用最近副本重开。示例可用内存展示这条路径。未交出的输入可能丢失，应用级持久化由未来产品决定。

## 构建与接入

公共工作区由 TypeScript 工具链构建。移动接口可以由 JS 使用方直接导入，三个原生示例都装配同一份 `dist/editor/`。其中包含入口 HTML、脚本、样式、字体、动态资源和版本清单。资源用相对路径，客户端负责打入本地资源目录和提供运行时映射。验证时用清单摘要确认三个示例加载了同一份内容。

客户端拿到已构建的离线包即可独立调试。平台差异通过本端适配解决，不手改生成的 JS。运行时默认离线，远程图片、图表和外部导航不能绕过宿主。加载失败时仍能在原生区域查看最近收到的文本。

## 三个 Codex 如何共同维护

各端自行决定语言细节、工程布局、调试方式和实现顺序。三个 Codex 都可修改公共层，包括替换 Muya 核心逻辑。上游原始版本保留在 Git 中用于对照。需要共同修正时，尽量把同一问题修在一处。

判断改动放在哪里，可以从复现位置出发。普通网页也能复现的编辑错误先查 Muya。三个容器都需要的交接规则放在移动层。仅某端的资源装载、键盘或进程问题留在本端客户端。修改共享接口时说明另外两端如何兼容，公共改动单独提交，便于三端一起采用或回退。
