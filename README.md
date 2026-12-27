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

- [代码架构](docs/ARCHITECTURE.md)说明公共层、客户端、构建产物、通信和生命周期。
- [上游维护](docs/UPSTREAM.md)记录首次取材位置、独立构建边界和后续同步方式。

给每个 Codex 的开场指令只需指定一个平台。

> 阅读 README 和代码架构，负责其中的〈平台〉客户端。自行选择实现方案，复用公共内核和离线页。涉及公共接口时说明对另外两端的影响，交接时给出可复现的运行方式和已验证范围。
