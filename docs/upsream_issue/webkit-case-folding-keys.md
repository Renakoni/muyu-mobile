# WebKit fails to parse the bundled Unicode case folding table

Reproduced on Windows with [Muya at b354187](https://github.com/marktext/marktext/tree/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya), Node 22.22.2, Vite 8.3.5 and Playwright 1.64.1. The original subtree is also available in local commit `339cf32`. No upstream report has been submitted.

## Reproduction

1. Build the unmodified package with `pnpm -C packages/muya build`.
2. Load the UMD output in Playwright WebKit 27.2. For a parse-only check, pass the text of `lib/umd/index.js` to the browser's `Function` constructor without invoking the function.
3. Repeat in Chromium 156. The same issue occurs in the built mobile page when it imports the unmodified core.

## Expected and observed behavior

Both browsers should parse the module before mounting the editor. Chromium did. WebKit reported `SyntaxError: Invalid character '\ua7ce'` before initialization. The generated code contains an unquoted property name for U+A7CE. The original key in `src/inline/caseFolding.json` is quoted. Nesting the mappings under one property does not preserve those quotes in the emitted JavaScript.

Any host with an affected JavaScript parser can fail at startup, even for an empty document. These browser results do not establish which native OS versions are affected.

## Local resolution

In `src/inline/referenceLabel.ts`, load the table as raw JSON text and parse it once. This preserves the Unicode mappings as data across both library and application builds. No global JSON bundler option is needed.

After the change, both browsers parsed the UMD and CommonJS bundles. The production mobile page loaded, edited Chinese text, performed undo and redo, and restored Markdown on both browser engines. The browser tests load the generated assets to catch regressions that source-level parser tests cannot see.
