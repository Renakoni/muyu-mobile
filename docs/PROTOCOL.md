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

从离线包 0.2.0 起，修订 0 的快照逐字保留传入的字符串，包括空串、原始表格和行尾。富文本实际提交后按 Muya 序列化规则输出。只切换焦点、选区或样式不改变修订。相同修订重复取稿复用同一份文本，`close` 只接受已成功回复且已结束组词的快照修订。

## 工具栏

命令参数和 `command` 在同一层。组词中请等待下一次提交。不要推测未公布的命令是否可用。无效参数返回 `INVALID_ARGUMENT`，未找到插入位置返回 `NO_SELECTION`。

```json
{"protocol":1,"instanceId":"example","requestId":5,"type":"command","command":"format","format":"strong"}
```

| command | 参数及行为 |
| --- | --- |
| `state` | 返回工具栏状态。页面还会在聚焦、选区或文稿变化后推送 `type:"state"`，不含正文 |
| `style` | 可选 `fontSize`（正数，已含系统缩放的 CSS 像素）、`lineHeight`（倍数 ≥ 1）、`dark`（布尔）、`background`、`foreground`、`accent`（`#RRGGBB`）。可在组词中更新，不重建文稿 |
| `focus`、`blur`、`selectAll` | 恢复或释放键盘焦点，按当前块、表格或全文选取 |
| `undo`、`redo` | 在当前文稿历史中移动 |
| `insertText`、`softBreak` | 用字符串 `text` 替换选区，或按 Shift+Enter 规则换行 |
| `format` | `format` 取 `strong`、`em`、`del`、`inline_code`、`inline_math`、`mark` 或 `clear` |
| `paragraph` | `block` 取 `paragraph`、`heading 1` 至 `heading 6`、`upgrade heading`、`degrade heading`、`blockquote`、`pre`、`hr`、`mathblock`、`ul-bullet`、`ol-order`、`ul-task`、`loose-list-item` 或 `reset-to-paragraph` |
| `table` | `action:"create"` 带整数 `rows`（含表头，至少 2 行）和 `columns`（至少 1 列）。已有表格支持 `rowAbove`、`rowBelow`、`columnLeft`、`columnRight`、`deleteRow`、`deleteColumn`、`deleteTable`、`alignLeft`、`alignCenter`、`alignRight`、`alignNone` |

工具栏状态含 `revision`、`pendingComposition`、`mode`、`focused`、`canUndo`、`canRedo`、`block`、`inTable`、`activeFormats`、`selection`（`none`、`caret`、`text`、`image` 或 `table`）及整数 `selectionToken`。打开异步面板前取一次 `state`，返回时仅在相同实例下将原令牌附在插入命令上。选区或修订已变时返回 `STALE_SELECTION`，让用户重新选择。
