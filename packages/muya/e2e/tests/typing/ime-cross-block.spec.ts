import { expect, test } from '../fixtures/muya';
import { getMarkdown } from '../helpers/api';
import { loadMarkdown } from '../helpers/keyboard';

test('IME replaces a cross-block selection in one undo step', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Input.imeSetComposition uses the Chrome DevTools Protocol');

    const original = '甲乙丙\n\n丁戊己\n';
    await loadMarkdown(page, original);
    await page.evaluate(() => window.muya!.focus());
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+ArrowDown');
    expect(await page.evaluate(() => getSelection()!.toString())).toBe('乙丙\n\n丁');

    const ime = await page.context().newCDPSession(page);
    await ime.send('Input.imeSetComposition', { text: 'hao', selectionStart: 3, selectionEnd: 3 });
    // Choosing a candidate can take longer than the normal typing history window.
    await page.clock.setFixedTime(new Date(Date.now() + 5_000));
    await ime.send('Input.insertText', { text: '好' });
    expect(await getMarkdown(page)).toBe('甲好戊己\n');

    await page.evaluate(() => window.muya!.undo());
    expect(await getMarkdown(page)).toBe(original);
    expect(await page.evaluate(() => getSelection()!.toString())).toBe('乙丙\n\n丁');
    await page.evaluate(() => window.muya!.redo());
    expect(await getMarkdown(page)).toBe('甲好戊己\n');
});
