# The fancy list comparison assumes a single Pandoc parser version

Reproduced on Windows with [the original fancy list test at b354187](https://github.com/marktext/marktext/blob/b35418715b83cc1f83b66014a1d12c52886966fb/packages/muya/src/state/__tests__/fancyLists.spec.ts), Node 22.22.2 and Pandoc 3.9. No upstream report has been submitted.

## Reproduction

Run `pnpm -C packages/muya test src/state/__tests__/fancyLists.spec.ts` with Pandoc 3.9 on PATH. Compare the result with Pandoc 3.15. The failing case is `a nested list has to start at one`. The following input, including a final newline, also reproduces the difference with `pandoc -f markdown -t json`.

```markdown
- x
  ii. foo
```

## Expected and observed behavior

The comparison should check the reference parser's result for the installed version. Pandoc 3.9 parses the second line as a lower-case Roman ordered sublist starting at two. Pandoc 3.15 returns two plain blocks within the bullet item. The fixture assumed the latter for all installed versions.

[Pandoc changed the sublist rule](https://github.com/jgm/pandoc/commit/8547196b4443c035abba798179681f1f6f87b867) in [3.10.1](https://github.com/jgm/pandoc/releases/tag/3.10.1). This affects the shared test environment on all three platforms. It does not demonstrate an editor parsing defect.

## Local resolution

Use the existing Pandoc version probe to select the exact expected structure on each side of 3.10.1. Keep the Muya assertion unchanged. All 173 tests in this file passed with both Pandoc 3.9 and 3.15.
