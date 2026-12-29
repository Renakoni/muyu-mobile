# 离线包和协议样例

执行 `pnpm install --frozen-lockfile`、`pnpm test`、`pnpm archive`。测试用受限的本地资源映射加载生产包。归档不重新构建，核对包版本、内核版本、协议、许可和全部资源摘要，拒绝源码映射和未支持的文件类型，随后写出 ZIP。不同工具版本可能产生不同的压缩字节，三个宿主可直接复用同一归档。

分发时固定来自可信构建的 ZIP 摘要。将内容解压到本地资源根下，按 `manifest.json` 的 `entry` 加载 `index.html`，只允许映射清单内的资源。保留 `licenses/` 中的 Muya、字体、Unicode 和依赖声明。构建工具生成的依赖列表不能为空，缺少许可正文的依赖需在 `Additional.txt` 中按名称和版本补充声明。

清单中的 `version` 是离线包版本，`coreVersion` 是 Muya 包版本，`protocol` 是通信协议版本。每个 `assets` 键为相对路径，值为文件原始字节的 SHA-256 小写十六进制。清单按键升序写入资源，宿主将该对象按此顺序序列化为无空白的 UTF-8 JSON，再取 SHA-256 得到 `digest`。清单本身不在 `assets` 内。`assets/` 下只放一层文件，文件名仅使用 ASCII 字母、数字、下划线、短横线和句点，不能以句点开头，保证各端按原路径取到资源。

归档后运行 `python -B -m unittest discover -s packages/mobile/tests -p test_archive.py -v`，验证打包失败场景、ZIP 摘要和解压后每个文件与测试页面的一致性。

## 从打开到关闭

在受信任主框架等待 `window.muyu` 或一次 `muyu-ready`，调用 `window.muyu.mount(port)`。见 [HostPort 接线](ARCHITECTURE.md#公共接口如何接起来)。以下每行是一条独立 JSON 消息。实际使用时取本次 `ready` 的实例 ID，按命令列表启用控件。页面先发送 `ready`，宿主发送 `open`、`command`、`snapshot`、`close`，按 `requestId` 匹配 `result` 或 `error`。

```jsonl
{"protocol":1,"instanceId":"example","type":"ready","commands":["focus","blur","undo","redo","state","selectAll","insertText","softBreak","format","paragraph","table","style","mode","search","find","replace","outline","jump","export","link","image","reloadImages"]}
{"protocol":1,"instanceId":"example","requestId":1,"type":"open","locale":"zh-Hans-CN","markdown":"甲乙丙\n\n丁戊己\n"}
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

`open.locale` 可选，传宿主界面的 BCP 47 语言标签，省略时取 `navigator.language`。`style.locale` 可在运行中切换界面语言，保留折叠、选区和撤销历史。支持德语、英语、西班牙语、法语、意大利语、日语、韩语、荷兰语、波兰语、葡萄牙语、俄语、土耳其语和简繁中文。中文按文字及地区选择，如 `zh-HK` 使用繁体。缺少对应资源时使用英语，无效标签返回 `INVALID_ARGUMENT`。

仅接受同一实例、修订未过期、含完整字符串且 `pendingComposition: false` 的快照。组词期间收到 `COMPOSITION_PENDING` 或未完成的快照时，等 `changed` 报告组词结束后重新取稿。写回完成只确认对应修订。用已接收的修订关闭，遇到 `STALE_REVISION` 留在原实例重新取稿。超时、渲染失败或 `EDITOR_ERROR` 保留最近的成功副本。关闭完成才能重挂并用新实例打开下一份文稿。

修订 0 的快照逐字保留传入的字符串，包括空串、原始表格和行尾。富文本实际提交后按 Muya 序列化规则输出。撤销或重做到打开或源码交接时的版本，恢复当时的精确原文，修订继续递增。外接键盘可用 Ctrl 或 ⌘ 配合 Z 撤销、Shift+Z 重做，也支持 Ctrl+Y。源码模式保留文本框自身的历史。

只切换焦点、选区或样式不改变修订。相同修订重复取稿复用同一份文本，`close` 只接受已成功回复且已结束组词的快照修订。

`open` 成功时正文已全部解析，首屏可编辑，后文可能仍在分批显示。这时可立即取快照、导出和读取完整目录。宿主无需等待滚动到底部，也无需读取页面 DOM。全选覆盖文末，跳转按标题标识定位，重名标题的标识各自独立。

按实例和请求号配对响应，不能依赖返回顺序。加载期间的非空 `search` 等待完整视图后给出准确计数。等待时仍可继续输入和取稿。新查询、清空查询、切换模式或跳转会使旧查询返回 `STALE_SEARCH`。文字已改返回 `STALE_REVISION`，仍在组词返回 `COMPOSITION_PENDING`。只对最新且成功的查询启用上一个、下一个和替换，关闭面板时发 `query: ""`。

## 工具栏

命令参数和 `command` 在同一层。组词中请等待下一次提交。不要推测未公布的命令是否可用。无效参数返回 `INVALID_ARGUMENT`，未找到插入位置返回 `NO_SELECTION`。

```json
{"protocol":1,"instanceId":"example","requestId":5,"type":"command","command":"format","format":"strong"}
```

| command | 参数及行为 |
| --- | --- |
| `state` | 返回工具栏状态。页面还会在聚焦、选区或文稿变化后推送 `type:"state"`，不含正文 |
| `style` | 可选 `locale`、`fontSize`（正数，已含系统缩放的 CSS 像素）、`lineHeight`（倍数 ≥ 1）、`dark`（布尔）、`background`、`foreground`、`accent`（`#RRGGBB`）。可在组词中更新，不重建文稿 |
| `focus`、`blur`、`selectAll` | 恢复或释放键盘焦点，或选取全文 |
| `mode` | `mode` 取 `edit`、`read` 或 `source`。阅读时拒绝写入并返回 `READ_ONLY`。源码输入立即计入修订，交回后全部文字变化记作一次撤销，包括只调整空行。文本未动时恢复原选区 |
| `search` | 字符串 `query`，布尔值 `caseSensitive`、`wholeWord` 默认关闭。源码模式按实际换行滚动至命中，保留宿主搜索框焦点。空查询退出，期间未修改时恢复原选区 |
| `find`、`replace` | `direction` 为 `next` 或 `previous`。替换传 `replacement` 和可选布尔值 `all`。三种搜索命令都返回 `count` 与从零开始的 `index`，无结果时为 -1 |
| `outline`、`jump` | 阅读或编辑时取 `items`，每项含标题标识 `id`、层级 `level` 和纯文本 `text`。发送 `jump` 和 `id` 可展开并定位。遇到 `HEADING_NOT_FOUND` 重新取目录 |
| `link`、`image` | 编辑时传 `href` 和可选 `text`，或图片引用 `src` 和可选 `alt`。可以附上 `selectionToken` |
| `reloadImages`、`export` | 重新读取图片，或按当前 `revision` 导出。见[图片与导出](#图片与导出) |
| `undo`、`redo` | 在当前文稿历史中移动 |
| `insertText`、`softBreak` | 用字符串 `text` 替换选区，或按 Shift+Enter 规则换行 |
| `format` | `format` 取 `strong`、`em`、`u`、`del`、`sup`、`sub`、`inline_code`、`inline_math`、`mark` 或 `clear` |
| `paragraph` | `block` 取 `paragraph`、`heading 1` 至 `heading 6`、`upgrade heading`、`degrade heading`、`blockquote`、`pre`、`hr`、`mathblock`、`html`、`front-matter`、`ul-bullet`、`ol-order`、`ul-task`、`loose-list-item` 或 `reset-to-paragraph`。HTML 块仅编辑源码，文首元数据最多插入一次 |
| `table` | `action:"create"` 带整数 `rows`（含表头，至少 2 行）和 `columns`（至少 1 列）。已有表格支持 `rowAbove`、`rowBelow`、`columnLeft`、`columnRight`、`deleteRow`、`deleteColumn`、`deleteTable`、`alignLeft`、`alignCenter`、`alignRight`、`alignNone` |

工具栏状态含 `revision`、`pendingComposition`、`mode`、`focused`、`canUndo`、`canRedo`、`block`、`inTable`、`activeFormats`、`selection`（`none`、`caret`、`text`、`image` 或 `table`）及整数 `selectionToken`。打开异步面板前取一次 `state`，返回时仅在相同实例下将原令牌附在插入命令上。选区或修订已变时返回 `STALE_SELECTION`，让用户重新选择。

## 图片与导出

在编辑或阅读界面打开搜索或源码时，离线页记录屏幕中部的段落或文字位置。清空搜索或退出源码时，如果文稿未改动，页面会尽量恢复原来的阅读位置，即使期间调过字号或行距。原位置不可测时退回原滚动距离。修改源码后按新光标定位。

在源码界面缩小视口时，页面只跟随原先可见、仍有焦点的插入光标。搜索时调整字号或行距会保留可见的选区位置。清空搜索时，未修改的源码会恢复原选区及方向。如果阅读时已滚离光标，排版变化后按原滚动比例定位。

离线页在本机渲染 Mermaid、Vega-Lite、流程图和时序图。PlantUML 需要远程服务，移动会话通过 Muya 的 `disablePlantuml` 选项将它保留为普通代码块。阅读时可查找和复制源码，页面不会将图表内容拼入外部图片地址。打印 HTML 保留图表源码。

代码块的语言栏保留标识后的说明，长文本可横向滚动。图表与代码块导出 Markdown 时保留围栏字符和长度，正文出现可提前闭合的围栏时会加长外层围栏。编辑和阅读模式下，点复制按钮只写入该块正文，无需选中文本。离线页在用户操作时调用 `navigator.clipboard.writeText`，仅在接口缺失时使用浏览器复制事件。拒绝写入时显示失败提示。宿主无需开放剪贴板读取权限或增加协议命令。

宿主可在 `open` 增加 `imageBase`，例如 `"/muyu-images/ce8c-95ba/"`。每次挂载换一个不透明标识（字母、数字、下划线或短横线）。显示路径为同源的 `imageBase + encodeURIComponent(src)`。仅允许当前文稿的托管引用和安全相对路径。宿主解一层编码，核对实例、原引用、授权和图片类型。新授权后调用 `reloadImages`，保留正文、选区和修订。缺省不请求附件。内嵌位图可离线显示。

读者轻触后页面发 `type:"link"` 与 `href`，或 `type:"image"` 与原文引用 `src`。编辑态普通点击定位或选图，工具栏可从 `state.href` 读取光标处的外链。宿主只接受可信主框架、当前实例的消息，并复核目标。可外跳的协议为 HTTP、HTTPS、mailto 和 tel。嵌入链接的图片优先触发外层链接。源码模式不外跳。

```json
{"protocol":1,"instanceId":"example","requestId":6,"type":"command","command":"export","revision":1,"print":true}
```

在关闭前，用快照的页面修订请求导出。成功响应包含同一修订的快照及 `images`。每项含 `src`、`start` 和 `end`，按原 Markdown 的 UTF-16 下标升序排列，含开始、不含末尾。引用定义只列一次，内嵌数据、代码、跨行的 HTML 图片地址和未使用的定义不列出。相对和远程地址也会列出，供宿主提示未附带的图片。替换时从后向前使用区间。宿主始终独立校验附件读取权限。

可选的布尔值 `print` 默认为假。开启时额外返回离线 `html`，公式使用内嵌字体。打印容器禁用任意导航和文件访问，只将 `https://print.marktext.invalid/image/` 加 `encodeURIComponent(src)` 映射到本稿已授权的图片。失败或无权读取时保留缺图提示。导出异步返回，不能按消息顺序推断对应关系。过期、组词中或渲染失败的结果不得用于分享或打印。
