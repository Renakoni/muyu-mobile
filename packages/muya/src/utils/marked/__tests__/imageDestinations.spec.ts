import { describe, expect, it } from 'vitest';
import { imageDestinations } from '../imageDestinations';

describe('source offsets for image export', () => {
    it('uses the original UTF-16 positions even when nested blocks unindent the same example', () => {
        const src = 'attachment://docs/湖边%20(2).png';
        const example = `![同名](${src})`;
        const before = [
            '---',
            `cover: ${example}`,
            '---',
            '',
            `😀 ${src}`,
            '',
            `    ${example}`,
            '',
            '~~~md',
            example,
            '~~~',
            '',
            `\\${example}`,
            '',
            `> - \`${example}\`[${src}](${src})`,
            '>   [![同名](',
        ].join('\r\n');
        const source = `${before + src} "标题")](https://example.org/)\r\n`;
        expect(imageDestinations(source)).toEqual([{ src, start: before.length, end: before.length + src.length }]);
    });

    it('returns each used definition once in order, handles table cells and skips alt text', () => {
        const source = [
            '[REF]: <天 气 (2).jpg>',
            '[ref]: duplicate.jpg',
            '[unused]: unused.png',
            '',
            '| A | B |',
            '|---|---|',
            '| ![图][Ref] | ![ref][] |',
            '',
            '![ref] ![![alt](nested.jpg)](outer.png) ![inline](data:image/png;base64,AA==)',
            '',
            '![code](../图.png "title") ![x](https://images.test/b?q=3&v=2)',
        ].join('\n');
        const ranges = imageDestinations(source);
        expect(ranges.map(item => item.src)).toEqual(['天 气 (2).jpg', 'outer.png', '../图.png', 'https://images.test/b?q=3&v=2']);
        for (const { start, end, src } of ranges)
            expect(source.slice(start, end)).toBe(src);
    });

    it('rewrites only the visible table cell even when escaped pipes are decoded or extra columns are dropped', () => {
        const source = [
            '> | 图 | 示例 |',
            '> |---|---|',
            '> | [![春\\|夏](a.png)](a.png) | `![春\\|夏](a.png)` | ![x](b.png) |',
            '> | ![x](b.png) | ![y](c\\|d.png) |',
        ].join('\r\n');
        const starts = [source.indexOf('a.png'), source.lastIndexOf('b.png'), source.indexOf('c\\|d.png')];
        expect(imageDestinations(source)).toEqual(['a.png', 'b.png', 'c\\|d.png'].map((src, i) => ({
            src,
            start: starts[i],
            end: starts[i] + src.length,
        })));
    });

    it('matches normalized definition labels and never rewrites markup spanning quoted HTML lines', () => {
        const source = '![x][ A  B ]\r\n\r\n[ A B ]: target.jpg\r\n\r\n> <img src="a\r\n> b.jpg">';
        const start = source.indexOf('target.jpg');
        expect(imageDestinations(source)).toEqual([{ src: 'target.jpg', start, end: start + 'target.jpg'.length }]);
    });

    it('uses only real HTML image attributes and excludes code, comments and scripts', () => {
        const source = [
            '<div><!-- <img src="no"> --><img alt="src=other" SRC = "目录/a (2).png">',
            '<script>"<img src=bad>"</script><pre><img src=example></pre></div>',
            '',
            'inline <code>![example](a) <img src=sample></code> <img src=photo.jpg title="photo.jpg">',
            '',
            '~~~',
            '<img src="no">',
            '~~~',
        ].join('\r\n');
        const ranges = imageDestinations(source);
        expect(ranges.map(item => item.src)).toEqual(['目录/a (2).png', 'photo.jpg']);
        for (const { start, end, src } of ranges) {
            expect(start).toEqual(source.indexOf(src));
            expect(source.slice(start, end)).toBe(src);
        }
    });
});
