# 离线包和协议样例

执行 `pnpm install --frozen-lockfile`、`pnpm test`、`pnpm archive`。测试用受限的本地资源映射加载生产包。归档不重新构建，核对全部文件后写出 ZIP。不同工具版本可能产生不同的压缩字节，三个宿主可直接复用同一归档。

分发时固定来自可信构建的 ZIP 摘要。将内容解压到本地资源根下，按 `manifest.json` 的 `entry` 加载 `index.html`，只允许映射清单内的资源。保留 `licenses/` 中的 Muya、字体、Unicode 和依赖声明。清单中的 `version` 是离线包版本，`coreVersion` 是 Muya 包版本，`protocol` 是通信协议版本。每个 `assets` 键为相对路径，值为文件原始字节的 SHA-256 小写十六进制。按键升序将对象序列化为无空白的 UTF-8 JSON，再取 SHA-256 得到 `digest`。清单本身不在 `assets` 内。

## 从打开到关闭

在受信任主框架等待 `window.muyu` 或一次 `muyu-ready`，调用 `window.muyu.mount(port)`。见 [HostPort 接线](ARCHITECTURE.md#公共接口如何接起来)。以下每行是一条独立 JSON 消息。实际使用时取本次 `ready` 的实例 ID，按命令列表启用控件。页面先发送 `ready`，宿主发送 `open`、`command`、`snapshot`、`close`，按 `requestId` 匹配 `result` 或 `error`。

```jsonl
{"protocol":1,"instanceId":"example","type":"ready","commands":["focus","undo","redo"]}
{"protocol":1,"instanceId":"example","requestId":1,"type":"open","markdown":"甲乙丙\n\n丁戊己\n"}
{"protocol":1,"instanceId":"example","type":"result","requestId":1}
{"protocol":1,"instanceId":"example","requestId":2,"type":"command","command":"focus"}
{"protocol":1,"instanceId":"example","type":"result","requestId":2}
{"protocol":1,"instanceId":"example","type":"changed","revision":0,"pendingComposition":true}
{"protocol":1,"instanceId":"example","type":"changed","revision":1,"pendingComposition":false}
{"protocol":1,"instanceId":"example","requestId":3,"type":"snapshot"}
{"protocol":1,"instanceId":"example","type":"result","requestId":3,"markdown":"甲好戊己\n","revision":1,"pendingComposition":false}
{"protocol":1,"instanceId":"example","requestId":4,"type":"close","revision":1}
{"protocol":1,"instanceId":"example","type":"result","requestId":4}
```

示例中用户跨段选择“乙丙”至“丁”，用输入法替换为“好”。实际的中间通知次数和修订号由事务决定。每个实例只打开一次，请求号从正整数开始严格递增。收到 `UNSUPPORTED_PROTOCOL` 停止接线，缺少命令或收到 `UNSUPPORTED_COMMAND` 时停用该操作。不同实例的消息直接丢弃。

仅接受同一实例、修订未过期、含完整字符串且 `pendingComposition: false` 的快照。组词期间收到 `COMPOSITION_PENDING` 或未完成的快照时，等 `changed` 报告组词结束后重新取稿。写回完成只确认对应修订。用已接收的修订关闭，遇到 `STALE_REVISION` 留在原实例重新取稿。超时、渲染失败或 `EDITOR_ERROR` 保留最近的成功副本。关闭完成才能重挂并用新实例打开下一份文稿。
