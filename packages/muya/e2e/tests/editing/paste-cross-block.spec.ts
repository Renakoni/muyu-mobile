import { expect, test } from '../fixtures/muya';
import { getMarkdown } from '../helpers/api';
import { loadMarkdown } from '../helpers/keyboard';
import { editor } from '../helpers/selectors';

const original = '甲乙丙\n\n丁戊己\n';

test.beforeEach(async ({ page }) => {
    await loadMarkdown(page, original);
    const selected = await page.evaluate((selector) => {
        window.muya!.focus();
        const [first, last] = Array.from(document.querySelectorAll(selector), node =>
            document.createTreeWalker(node, NodeFilter.SHOW_TEXT).nextNode()!);
        document.getSelection()!.setBaseAndExtent(last, 1, first, 1);
        return document.getSelection()!.toString();
    }, editor.paragraphContent);
    expect(selected).toBe('乙丙\n\n丁');
});

test('one undo restores the cross-block selection replaced by a paste', async ({ page }) => {
    await page.evaluate(async () => {
        const clipboardData = new DataTransfer();
        clipboardData.setData('text/plain', '春天🌱');
        await window.muya!.editor.clipboard.pasteHandler(new ClipboardEvent('paste', { clipboardData }));
    });
    expect(await getMarkdown(page)).toBe('甲春天🌱戊己\n');
    await page.evaluate(() => window.muya!.undo());
    expect(await getMarkdown(page)).toBe(original);
    expect(await page.evaluate(() => document.getSelection()?.toString())).toBe('乙丙\n\n丁');
    await page.evaluate(() => window.muya!.redo());
    expect(await getMarkdown(page)).toBe('甲春天🌱戊己\n');
});

test('a moved selection cancels a pending paste without deleting the old range', async ({ page }) => {
    await page.evaluate(async () => {
        const muya = window.muya!;
        const clipboardData = new DataTransfer();
        clipboardData.setData('text/plain', '春天');
        const paste = muya.editor.clipboard.pasteHandler(new ClipboardEvent('paste', { clipboardData }));
        muya.editor.scrollPage!.firstContentInDescendant()!.setCursor(0, 0);
        await paste;
    });
    expect(await getMarkdown(page)).toBe(original);
});
