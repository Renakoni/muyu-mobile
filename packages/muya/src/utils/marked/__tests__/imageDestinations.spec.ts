import { describe, expect, it } from 'vitest';
import { imageDestinations } from '../imageDestinations';

describe('source offsets for image export', () => {
    it('uses the original UTF-16 positions even when nested blocks unindent the same example', () => {
        const src = 'attachment://docs/湖边%20(2).png';
        const example = `![同名](${src})`;
        const before = [
            '---', 'cover: ' + example, '---', '',
            '😀 ' + src, '', '    ' + example, '',
            '~~~md', example, '~~~', '', '\\' + example, '',
            `> - \`${example}\`[${src}](${src})`, '>   [![同名](',
        ].join('\r\n');
        const source = before + src + ' "标题")](https://example.org/)\r\n';
        expect(imageDestinations(source)).toEqual([{ src, start: before.length, end: before.length + src.length }]);
    });

    it('returns each used definition once in order, handles table cells and skips alt text', () => {
        const source = [
            '[REF]: <天 气 (2).jpg>', '[ref]: duplicate.jpg', '[unused]: unused.png', '',
            '| A | B |', '|---|---|', '| ![图][Ref] | ![ref][] |', '',
            '![ref] ![![alt](nested.jpg)](outer.png) ![inline](data:image/png;base64,AA==)',
            '', '![code](../图.png "title") ![x](https://images.test/b?q=3&v=2)',
        ].join('\n');
        const ranges = imageDestinations(source);
        expect(ranges.map(item => item.src)).toEqual(['天 气 (2).jpg', 'outer.png', '../图.png', 'https://images.test/b?q=3&v=2']);
        for (const { start, end, src } of ranges)
            expect(source.slice(start, end)).toBe(src);
    });

    it('uses only real HTML image attributes and excludes code, comments and scripts', () => {
        const source = [
            '<div><!-- <img src="no"> --><img alt="src=other" SRC = "目录/a (2).png">',
            '<script>"<img src=bad>"</script><pre><img src=example></pre></div>', '',
            'inline <code>![example](a) <img src=sample></code> <img src=photo.jpg title="photo.jpg">', '',
            '~~~', '<img src="no">', '~~~',
        ].join('\r\n');
        const ranges = imageDestinations(source);
        expect(ranges.map(item => item.src)).toEqual(['目录/a (2).png', 'photo.jpg']);
        for (const { start, end, src } of ranges) {
            expect(start).toEqual(source.indexOf(src));
            expect(source.slice(start, end)).toBe(src);
        }
    });
});
