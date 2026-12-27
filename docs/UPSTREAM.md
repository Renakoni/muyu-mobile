# 上游维护

[项目定位](../README.md) · [代码架构](ARCHITECTURE.md)

**唯一上游是 [marktext/marktext 的 `packages/muya`](https://github.com/marktext/marktext/tree/develop/packages/muya)**。首次直接取该目录，后续关注 `develop` 上的相关变化，每次取材固定具体提交。[旧的独立仓库已迁移并归档](https://github.com/marktext/muya/blob/d0be21ce61c6e17fbccaa095e166ad6d09f4008b/README.md)。

[上游架构](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/website/content/docs/dev/ARCHITECTURE.md)将 Muya 作为独立编辑器包维护。移动仓库复用这个内核，自行维护移动接口和示例，独立构建与发布。

## 首次取材参考

2026-12-27 首次导入的快照如下。原始源码保存在本仓提交 `339cf328fe40da7cf3d1c5b8a26a9c07529b2ecf`，其中 `packages/muya` 的 Git tree ID 与上游完全一致。此后可根据移动端需要直接修改核心实现。

| 项目 | 参考值 |
| --- | --- |
| 上游提交 | [`b35418715b83cc1f83b66014a1d12c52886966fb`](https://github.com/marktext/marktext/commit/b35418715b83cc1f83b66014a1d12c52886966fb) |
| 目录与 Git tree ID | [`packages/muya`](https://github.com/marktext/marktext/tree/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya) · `3763710a898d3dcceee945aeceb0dde5d7a78172` |
| 上游包与入口 | [`@muyajs/core` 0.2.0](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya/package.json) · [`src/index.ts`](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya/src/index.ts) |
| 工作区 | [根清单](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/package.json) 使用 Node.js ≥ 22.12.0、pnpm 10.33.4。[工作区配置](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/pnpm-workspace.yaml)还包含内核自己的 `examples` 与 `e2e` |

## 本地差异和上游问题

已记录 [WebKit 无法解析打包后的 Unicode 键](upsream_issue/webkit-case-folding-keys.md)和 [Pandoc 有序子列表的版本差异](upsream_issue/pandoc-ordered-sublist-version.md)。每个问题在 `docs/upsream_issue/` 单独用英文记录。导入时随包保留的历史仓库链接不改变本项目的上游选择。

## 保持独立，也能继续跟进上游

**源码**　保留 `packages/muya` 原路径和测试。首次导入单独提交，按 tree ID 复核。移动层和客户端另行演进，通用修复尽量保持小而独立。保留[上游根许可](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/LICENSE)、[Unicode 数据声明](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya/src/inline/caseFolding.LICENSE.txt)与[字体声明](https://github.com/marktext/marktext/tree/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya/src/assets/styles/fonts)。

**构建**　在本仓建立最小工作区和锁文件，只带入内核实际依赖的配置。无需桌面应用、Electron 或任何移动产品工程。上游开发入口指向源码，打包入口指向 `lib`，应在独立目录验证实际产物。

**验证**　沿用上游单测、[规范测试与已知差异](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya/test/spec/expected-failures.json)、[浏览器用例](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya/e2e/playwright.config.ts)。三端使用本仓的同一组样稿，在真机上验证输入法、选区和编辑器重建。浏览器结果与实机结果分别记录。

**更新**　记录最近审阅的上游提交与实际采用的补丁。比较下一次上游变更时，一起检查公开接口、依赖和相关测试。候选版本记录本仓提交、上游来源、协议版本、资源摘要与实测范围。出现退化时可以撤回单个补丁或换回上一个匹配的离线包和客户端绑定。
