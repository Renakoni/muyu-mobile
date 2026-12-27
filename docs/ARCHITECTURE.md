# 代码架构

[项目定位](../README.md) · [上游维护](UPSTREAM.md)

**一个共享的编辑器，三个独立的客户端。** 共用代码决定文稿如何编辑，客户端决定编辑器如何在本系统运行。三端都从同一份上游 Muya 开始。实验保留 TypeScript 与 DOM 编辑面，先验证它在三个系统 Web 容器里的能力和局限。

## 目录和依赖关系

下面是拟议的代码边界。客户端内部的工程结构由各端自行决定。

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

### `packages/mobile` 负责把内核交给宿主

同一个包内有两个职责，初期无需单独拆包。

- **编辑会话**封装 Muya 的创建、命令、输入状态、全文快照与销毁。它接受 DOM 容器和普通数据，不感知 Android、iOS 或鸿蒙。可直接在浏览器里验证。
- **离线编辑页**提供挂载点、公共样式和资源，负责把宿主消息转换成会话调用。编辑页不理解平台的文件路径、权限模型或业务界面。

两者分开后，可以在普通网页里直接复现编辑问题，也可以在原生示例里验证容器差异。客户端通过公共接口操作文稿，不直接修改 DOM 或编辑树。

## 三个客户端

每个客户端包含一个小型原生窗口，只在编辑区使用系统 Web 容器。平台语言和装载方式是建议，具体实现由对应 Codex 决定。

| 客户端 | 建议起点 | 适配关注点 |
| --- | --- | --- |
| Android | Kotlin、[WebViewAssetLoader](https://developer.android.com/reference/androidx/webkit/WebViewAssetLoader)、[WebView 消息通道](https://developer.android.com/develop/ui/views/layout/webapps/native-api-access-jsbridge) | WebView 提供方差异、输入法与系统选区、返回键、[渲染进程退出](https://developer.android.com/develop/ui/views/layout/webapps/handle-termination) |
| iOS | Swift、WKWebView、[WKScriptMessageHandler](https://developer.apple.com/documentation/webkit/wkscriptmessagehandler) | [消息来源与主框架](https://developer.apple.com/documentation/webkit/wkframeinfo)、系统标记文本、选区菜单、安全区、[内容进程终止](https://developer.apple.com/documentation/webkit/wknavigationdelegate/webviewwebcontentprocessdidterminate%28_%3A%29) |
| 原生鸿蒙 | ArkTS、ArkUI、[ArkWeb 本地资源](https://developer.huawei.com/consumer/cn/doc/HarmonyOS-references/arkts-basic-components-web/) | [可信消息通道](https://developer.huawei.com/consumer/cn/doc/doccenter-app-security/bpta-arkweb-component-security/)、资源映射、键盘避让、[渲染进程退出](https://developer.huawei.com/consumer/cn/doc/harmonyos-references/arkts-basic-components-web-events/) |

宿主负责系统手势、可视区域、权限和外部能力，编辑页负责内容内的光标与滚动。键盘弹起时先约定可视区域和坐标单位，避免两边同时移动页面。剪贴板、图片或链接需要系统能力时，由宿主处理或明确拒绝。正文始终保留原始 Markdown 引用。

## 公共接口如何接起来

平台特有的脚本和原生桥接代码放在对应客户端。客户端把各自的消息机制适配成编辑页能使用的双向通道。下面只表达模块边界，函数名和字段可根据三端验证结果调整。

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

**连接**　客户端装载可信的本地编辑页，提供通道。页面绑定完成并报告协议版本和能力后，宿主才发送文稿。通道只服务于当前的本地编辑页，不接受外部页面或子框架的调用。每次挂载使用新的实例标识，请求与响应通过请求标识关联。页面被替换后，旧实例的消息立即失效。

**编辑**　宿主可以发送打开、命令、取快照和关闭请求。页面主动报告就绪、修订变化、组合输入状态和错误。修订只在本实例内表示正文修改顺序。高频事件只发状态，取样时才传全文。首版建议用 JSON 传递消息，正文始终作为数据传递，不拼成可执行脚本。

**交接**　依照 [Muya 事务接口](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya/README.md) 刷新已提交操作，再取完整 Markdown。系统输入法仍在组词时保留组合状态，不能把刷新队列当成输入完成。最终交接要等组合结束，并确认取样期间没有换实例或新修改。超时和失败不能伪装成空稿。

**重建**　正文编辑期间，Muya 持有活动状态，宿主持有最近一次成功接收的快照。正常销毁时解除监听并释放资源。渲染进程退出时由宿主废弃通道，新建实例后用最近副本重开。示例可用内存展示这条路径。未交出的输入可能丢失，应用级持久化由未来产品决定。

## 构建与接入

公共工作区由 TypeScript 工具链构建。移动接口可以由 JS 使用方直接导入，三个原生示例都装配同一份 `dist/editor/`。其中包含入口 HTML、脚本、样式、字体、动态资源和版本清单。资源用相对路径，客户端负责打入本地资源目录和提供运行时映射。验证时用清单摘要确认三个示例加载了同一份内容。

客户端拿到已构建的离线包即可独立调试。平台差异通过本端适配解决，不手改生成的 JS。运行时默认离线，远程图片、图表和外部导航不能绕过宿主。加载失败时仍能在原生区域查看最近收到的文本。

## 三个 Codex 如何共同维护

各端自行决定语言细节、工程布局、调试方式和实现顺序。三个 Codex 都可以改公共层。首次导入上游、创建公共入口时，由最先开始这项工作的 Codex 说明正在改的共享文件，另外两端可按通道约定先验证本地页。三端随后复用同一次导入和同一个入口。

判断改动放在哪里，可以从复现位置出发。普通网页也能复现的编辑错误先查 Muya。三个容器都需要的交接规则放在移动层。仅某端的资源装载、键盘或进程问题留在本端客户端。修改共享接口时说明另外两端如何兼容，公共改动单独提交，便于三端一起采用或回退。
