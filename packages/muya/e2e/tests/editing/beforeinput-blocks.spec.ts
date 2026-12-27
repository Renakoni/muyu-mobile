import { expect, test } from '../fixtures/muya';
import { getMarkdown } from '../helpers/api';
import { loadMarkdown } from '../helpers/keyboard';
import { editor } from '../helpers/selectors';
import { detachedBlocks } from '../helpers/tree';

const original = '春江花月夜\n\n沿岸散步\n';

// A software keyboard can request a structural edit without sending a usable keydown.
// WebKit's editing commands exercise the native DOM mutation if beforeinput isn't cancelled.
for (const [inputType, command, range, expected] of [
    ['insertParagraph', 'insertParagraph', [0, 2, 0, 2], '春江\n\n花月夜\n\n沿岸散步\n'],
    ['insertParagraph', 'insertParagraph', [0, 2, 1, 1], '春江\n\n岸散步\n'],
    ['insertLineBreak', 'insertLineBreak', [0, 2, 1, 1], '春江\n岸散步\n'],
    ['deleteContentBackward', 'delete', [1, 0, 1, 0], '春江花月夜沿岸散步\n'],
    ['deleteContentForward', 'forwardDelete', [0, 5, 0, 5], '春江花月夜沿岸散步\n'],
] as const) {
    test(`${inputType} without keydown at ${range.join(',')} keeps the document and undo intact`, async ({ page, browserName }) => {
        await loadMarkdown(page, original);
        await page.evaluate(({ selector, inputType, command, range, native }) => {
            const root = window.muya!.domNode;
            root.focus();
            const texts = Array.from(root.querySelectorAll(selector), node =>
                document.createTreeWalker(node, NodeFilter.SHOW_TEXT).nextNode()!);
            const [from, start, to, end] = range;
            document.getSelection()!.setBaseAndExtent(texts[from], start, texts[to], end);
            if (native)
                document.execCommand(command);
            else
                root.dispatchEvent(new InputEvent('beforeinput', { inputType, bubbles: true, cancelable: true }));
        }, { selector: editor.paragraphContent, inputType, command, range, native: browserName === 'webkit' });

        expect(await getMarkdown(page)).toBe(expected);
        expect(await detachedBlocks(page)).toEqual([]);
        await page.evaluate(() => window.muya!.undo());
        expect(await getMarkdown(page)).toBe(original);
    });
}

test('a soft break at the end of a paragraph stays a single newline when typing resumes', async ({ page, browserName }) => {
    await loadMarkdown(page, '第一行\n');
    await page.evaluate((native) => {
        const muya = window.muya!;
        muya.editor.scrollPage!.firstContentInDescendant()!.setCursor(3, 3);
        if (native)
            document.execCommand('insertLineBreak');
        else
            muya.domNode.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertLineBreak', bubbles: true, cancelable: true }));
    }, browserName === 'webkit');
    await page.keyboard.insertText('你好');
    expect(await getMarkdown(page)).toBe('第一行\n你好\n');
    await expect(page.locator(editor.paragraph)).toHaveCount(1);
});

test('system undo and redo update both the paragraph and its Markdown', async ({ page, browserName }) => {
    await loadMarkdown(page, '输入\n');
    await page.evaluate(() => window.muya!.editor.scrollPage!.firstContentInDescendant()!.setCursor(2, 2));
    await page.keyboard.insertText('中文');
    expect(await getMarkdown(page)).toBe('输入中文\n');

    for (const [inputType, text] of [['historyUndo', '输入'], ['historyRedo', '输入中文']]) {
        const prevented = await page.evaluate(({ inputType, native }) => {
            const root = window.muya!.domNode;
            let cancelled = false;
            root.addEventListener('beforeinput', (event) => {
                cancelled = event.defaultPrevented;
            }, { once: true });
            if (native)
                document.execCommand(inputType === 'historyUndo' ? 'undo' : 'redo');
            else
                root.dispatchEvent(new InputEvent('beforeinput', { inputType, bubbles: true, cancelable: true }));
            return cancelled;
        }, { inputType, native: browserName === 'webkit' });
        expect(await getMarkdown(page)).toBe(`${text}\n`);
        expect(prevented).toBe(true);
        await expect(page.locator(editor.paragraph)).toHaveText(text);
    }
});
