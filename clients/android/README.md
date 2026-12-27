# Muyu Android

在一个原生 Activity 中用系统 WebView 编辑[共用样稿](../../fixtures/roundtrip.md)。首次启动、输入、撤销和取回 Markdown 均可离线完成。工程只消费[公共编辑页](../../docs/ARCHITECTURE.md#公共接口如何接起来)和样稿。

## 运行

使用 JDK 17、Android SDK Platform 36 和 Build Tools 36.0.0。设置 `ANDROID_HOME` 或在本目录的 `local.properties` 中指定 SDK。运行设备需要 Android 8.0（API 26）或以上和近期的系统 WebView。

编辑器需要 `WEB_MESSAGE_LISTENER`、ES2020 语法以及 `Element.prototype.replaceChildren`、`Array.prototype.at` 和 `Object.hasOwn` 等运行时能力。仅凭系统版本无法判断能否编辑。例如 Android 11 模拟器自带的 WebView 83 支持消息通道，但缺少打开 Markdown 所需的 API。此时可复制原生副本，更新系统 WebView 后重试。

从仓库根目录运行，已有完整 `dist/editor/` 时可省略 pnpm 步骤。Windows 使用 `gradlew.bat`，其余平台使用 `./gradlew`。

```sh
pnpm install --frozen-lockfile
pnpm build
cd clients/android
./gradlew :app:installDebug
adb shell am start -n dev.muyu.android/.MainActivity
```

也可直接用 Android Studio 打开 `clients/android/`。Gradle 按构建变体将 `dist/editor/` 原样装入 APK 的 `assets/editor/`，包含清单与许可。修改公共源码后请重新运行 `pnpm build`。构建所需依赖在首次解析时可能需要联网。

## 操作与恢复

- 点正文定位光标，或点键盘图标继续输入。使用实体键盘时可按 Tab 进入正文。在标题开头输入会保留 `#` 标记。进入正文后，Tab 和 Shift+Tab 由 Muya 处理。可使用系统选区手柄、复制粘贴菜单和工具栏撤销、重做。WebView 报告正在组词时，示例暂停取样和交接。
- 使用拼音时，建议先选词再旋转屏幕或取回正文。Android 15 模拟器上的 Gboard 14.2 开启行内组词后，旋转时可能直接提交拼音字母。此时可以撤销。关闭行内组词后，待选拼音可能只存在于输入法内，WebView 无法感知。
- 点右上角代码图标，宿主取得完整快照，按修订号关闭编辑器，并用原生可选文本展示 Markdown。点“重新编辑”或返回键从副本新建 WebView。重开会重置选区和撤销历史。
- 在编辑界面按返回键先收起软键盘，再次返回会取样、关闭并退出。系统栏、刘海和键盘占用的区域统一从原生布局扣除。旋转时保留同一编辑实例。窗口高度小于 480 dp 时，软键盘展开期间自动隐藏工具栏，收起键盘即可恢复。
- 示例只维护一份小文稿。编辑停顿 250 毫秒、切换后台或主动关闭时，宿主请求完整快照并在后台线程用 `AtomicFile` 更新应用私有目录 `noBackupFilesDir` 下的 `draft.md`。文件为 UTF-8 明文。进程被终止后从该副本启动。仍在组词、尚未取样或未写完的内容可能丢失。
- WebView 不可用、加载超时或渲染进程退出时显示原生副本。可先选中并复制正文，再点“重试”。应用不申请网络或存储权限，不打开外部链接，也不加载远端图片。

## 验证

```sh
./gradlew :app:testDebugUnitTest :app:lintDebug
./gradlew :app:connectedDebugAndroidTest
```

设备测试会临时替换示例文稿，请使用装有受支持 WebView 的专用模拟器或测试机，连接硬件键盘时也需允许显示软键盘。

- 键盘测试检查首次点击能否唤起系统键盘，以及收起再唤起后能否替换原选区。另有用例从窗口发送 Tab 按键，验证输入中文后首行仍是标题。
- 组词测试在测试窗口创建时[隔离系统键盘](https://developer.android.com/develop/ui/views/touch-and-input/keyboard-input/visibility)，通过 WebView 的 `InputConnection` 发送组词和提交操作，避免两套输入源互相打断。用例覆盖跨段替换、撤销重做、取回正文、重新挂载和后台重建。API 29 起还会在组词期间终止渲染进程，检查恢复的正文只包含已提交的输入。
- 草稿恢复测试模拟[旧版 AtomicFile](https://android.googlesource.com/platform/frameworks/base/+/android-8.0.0_r1/core/java/android/util/AtomicFile.java#85) 写入中断后只剩备份的状态，确认重新打开并取回的是上次提交的正文。

手工复核时请记录系统、WebView 提供方、输入法版本和是否启用行内组词。新建或重启模拟器后，Gboard 可能需要先下载或重新加载中文词典。先在系统搜索框里确认断网时能选出汉字，再测试编辑器。

1. 断网打开样稿，在段落中间和末尾输入中文，试用候选、退格和回车。
2. 长按“桥”，拖动手柄选到“随身清单”结尾。收起再打开键盘，用拼音输入“好”。原生副本中该段应以“石好”结尾，清单项保留，清单标题消失。查看副本前可先撤销、重做，确认整个替换只占一步。
3. 全选复制样稿，在末尾另起一行粘贴。输入中文后继续组词，确认浮动拼音栏没有遮住刚写的字。旋转屏幕，再切换前后台，检查光标和原生副本。

### 模拟器实测

以下为 x86_64 模拟器的离线验证结果。未覆盖真机和厂商输入法。

| Android | WebView | Gboard | 手工复核 |
| --- | --- | --- | --- |
| 8.0 / 11 | 69 / 83 | — | 旧版提示、重试、原生副本、全选后复制到系统搜索框 |
| 13 | 109 | 12.4 | 浮动拼音、跨段替换、返回键、Tab 聚焦与清单缩进 |
| 15 | 124 | 14.2 | 行内与浮动拼音、选区手柄、长文粘贴、横屏、草稿恢复 |
| 16 | 133 | 15.1 | 行内与浮动拼音、标题输入、320 dp 宽和 200% 字号下选词与撤销、写入失败后重试 |
| 17 | 145 | 17.2 | 行内拼音、跨段替换、收起和重开键盘后保留选区 |

在 Android 15 的 `user` 镜像上，只有 Debug 包开启了 WebView 调试。同一份 Release 包在 `userdebug` 镜像上也有调试端口，这是该版本 [WebView 的系统调试行为](https://chromium.googlesource.com/chromium/src/+/refs/tags/124.0.6367.219/android_webview/glue/java/src/com/android/webview/chromium/WebViewChromiumAwInit.java#234)。复核发布包时请同时记录 `adb shell getprop ro.build.type`。

## 边界

[WebViewAssetLoader](https://developer.android.com/develop/ui/views/layout/webapps/load-local-content) 映射 APK 中的编辑页资源。固定适配脚本只调用 `window.muyu.mount(port)`。[Web 消息通道](https://developer.android.com/develop/ui/views/layout/webapps/native-api-access-jsbridge) 校验来源与主框架，正文始终作为 JSON 字符串传递。每个 WebView 独占一个协议实例。销毁时取消待处理的请求，[渲染进程退出](https://developer.android.com/develop/ui/views/layout/webapps/handle-termination) 后弃用对应的 WebView。
