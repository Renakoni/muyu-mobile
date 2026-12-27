# Muya 原生鸿蒙示例

ArkTS Stage 工程，支持手机和平板。ArkUI 提供操作栏和只读 Markdown 副本，ArkWeb 只承载[共用编辑页](../../packages/mobile/index.html)。目标为 HarmonyOS 5.1.0（API 18），最低兼容 5.0.0（API 12）。

## 构建与启动

使用 DevEco Studio 或[华为命令行工具](https://developer.huawei.com/consumer/cn/doc/harmonyos-guides/ide-commandline-get/)。构建公共页使用仓库指定的 Node.js 22.12+ 和 pnpm 10.33.4。鸿蒙工程已用命令行工具 5.1.0.840、JDK 17 和内置 SDK 构建。运行 `ohpm` 和 `hvigorw` 前，将 `JAVA_HOME` 指向 JDK，`DEVECO_SDK_HOME` 指向工具包的 `sdk`，将工具包的 `bin` 加入 PATH。

在仓库根目录执行以下命令。已有 `dist/editor/` 时可直接从第三步开始。

```sh
pnpm install --frozen-lockfile
pnpm build
node clients/harmonyos/prepare.mjs
cd clients/harmonyos
ohpm install --all
hvigorw --mode module -p product=default -p module=entry@default -p buildMode=debug assembleHap --no-daemon
```

每次更换共用离线包或[样稿](../../fixtures/roundtrip.md)后重跑 `prepare.mjs`。脚本先校验清单摘要和各文件的 SHA-256，再更新 `entry/src/main/resources/rawfile/` 下的生成目录和样稿。清单及许可随包保留。应用操作栏右侧显示摘要前八位，可与 `pnpm build` 的输出比对。

将 `buildMode=debug` 换为 `buildMode=release` 可构建发布包。无签名配置时两种构建均输出到 `entry/build/default/outputs/default/entry-default-unsigned.hap`，后一次会覆盖前一次。设备调试时，在 DevEco Studio 打开本目录，在 Project Structure 的 Signing Configs 中配置本机调试签名，用 `hdc list targets` 确认设备后运行 `entry`。请将证书、密钥、签名配置和个人路径留在本机。包名为 `com.example.muyumobile`，入口为 `EntryAbility`。

## 编辑与恢复

- [OfflinePage.ets](entry/src/main/ets/OfflinePage.ets) 将固定地址 `https://muyu.invalid/index.html` 映射到包内资源，让入口和模块脚本[使用同一来源](https://developer.huawei.com/consumer/cn/doc/HarmonyOS-Guides/web-white-screen/)。仅主框架可以打开入口，子资源按清单全路径和 MIME 类型取用。其他请求返回本地 404，应用不声明联网权限。
- [Index.ets](entry/src/main/ets/pages/Index.ets) 在入口加载后安装固定的通道适配脚本，向指定来源移交一个 `WebMessagePort`。页面只能通过端口收发字符串，正文不进入脚本。ArkWeb 使用 `RESIZE_CONTENT` 调整视口，保留系统输入法和选区菜单。[公共页](../../packages/mobile/src/page.ts)负责将被遮住的光标滚回可见区，宿主不改编辑器 DOM。
- [EditorSession.ets](entry/src/main/ets/EditorSession.ets) 实现[协议 1](../../docs/ARCHITECTURE.md#公共接口如何接起来)。收到兼容的 `ready` 才发送样稿，按能力启用命令。编辑后约 350 ms 取回一次完整副本，退到后台时也尝试取稿。返回前台时若仍有未取回的修订，会再次尝试。组词、超时、取样错误或旧实例的消息不能覆盖副本。
- **取稿**展示最新确认的 Markdown。**重建**先取稿，再用相同修订号请求关闭。只有收到关闭确认才换 Web 组件。修订过期时保留当前会话，可完成输入后重试。
- 渲染进程退出后废弃旧端口和回调，用最近副本重开。30 秒内重复退出或加载失败时保留原生文本和重试入口。副本仅在页面内存中，未交接的输入可能丢失。整个应用进程退出后重新打开样稿。

## 验证

在仓库根目录准备好离线资源和[公共测试使用的 Chromium](../../README.md#公共起点)，执行以下命令。

```sh
node --test clients/harmonyos/tests/host.test.mjs
```

测试复用公共工作区的 TypeScript 和 Playwright，运行客户端的资源映射、会话与端口脚本。Chromium 通过 `MessageChannel` 连接打包用的离线页，检查缩小视口后选区是否保留、跨段替换后取稿是否残留旧段落，以及撤销、重做和重新挂载。ArkUI 和 ArkWeb 需另在设备上验证。

OpenHarmony 5.1 的 Windows 预览器会模拟 `getRawFileContentSync` 和 `TextDecoder`。这里实测拿到空内容，显示“无法打开离线资源”和“重新加载”。请在设备上验证实际资源加载、消息端口和系统输入。

| 设备检查 | 预期结果 |
| --- | --- |
| 断网冷启动，对照资源摘要 | 出现“雨后散步”、中英文、清单和 🌿，未打开外部页面 |
| 在末段用拼音输入，候选未确认时切后台再返回 | 组词中不能重建或误报取稿成功。确认后取稿，候选只出现一次，撤销和重做可还原 |
| 长按并拖动两端手柄跨段选择，复制后折叠选区 | 系统选区菜单可用，滚动和拖动不触发工具栏或重建 |
| 在两段“甲乙丙”和“丁戊己”中，从“乙”选到“丁”，用拼音输入“好” | 正文和取稿都只剩“甲好戊己”，一次撤销恢复原文和选区，重做再重建后无残留段落 |
| 在末行连续输入，收起并再次拉起键盘，旋转屏幕 | 插入点可见，页面没有重复上移或遗留键盘高度的空白 |
| 键盘打开时粘贴多屏文字，依次撤销、重做，再在空行输入拼音 | 每次操作后插入点均在可见区，候选栏不遮挡当前行 |
| 取稿，重建，再取稿 | 两次完整 Markdown 一致，新实例的修订从零开始 |
| 在调试设备上结束本应用的 Web 渲染进程 | 恢复最后一份已确认副本并显示提醒。连续失败时能在原生区查看副本并重试 |
