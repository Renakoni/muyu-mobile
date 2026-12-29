import type { Token, Tokens } from 'marked';
import type { DefaultTreeAdapterTypes } from 'parse5';
import type { ILexOption } from './types';
import { Lexer } from 'marked';
import { parseFragment } from 'parse5';
import { definitionWithTabs } from './extensions/referenceDefinitionTabs';
import frontMatter from './frontMatter';
import { createBlockParser } from './lexBlock';
import { DEFAULT_OPTIONS } from './options';

export interface IImageDestination {
    src: string;
    start: number;
    end: number;
}

type RecordRange = (offset: number, length: number, label?: string) => void;

// A container's children omit list markers, quote prefixes and indentation.
// Match each line inside its parent; never look up an image by URL globally.
function locate(text: string, raw: string, from: number, limit: number) {
    const lines = raw.split('\n');
    const starts: number[] = [];
    let end = from;
    for (const [i, line] of lines.entries()) {
        if (i > 0) {
            const newline = text.indexOf('\n', end);
            if (newline < 0 || newline >= limit)
                return;
            end = newline + 1;
        }
        const start = text.indexOf(line, end);
        if (start < 0 || start + line.length > limit)
            return;
        starts.push(start);
        end = start + line.length;
    }
    return {
        start: starts[0],
        end,
        at(offset: number) {
            let line = 0;
            while (line + 1 < lines.length && offset > lines[line].length)
                offset -= lines[line++].length + 1;
            return starts[line] + offset;
        },
    };
}

function htmlImages(raw: string, record: RecordRange) {
    if (!/<img[\s/>]/i.test(raw))
        return;
    function visit(node: DefaultTreeAdapterTypes.Node) {
        if ('tagName' in node) {
            if (['pre', 'code', 'script', 'style', 'template', 'noscript'].includes(node.tagName))
                return;
            const attr = node.sourceCodeLocation?.attrs?.src;
            if (node.tagName === 'img' && attr) {
                const value = /^src\s*=\s*(['"]?)([\s\S]*?)\1$/i.exec(raw.slice(attr.startOffset, attr.endOffset));
                if (value)
                    record(attr.endOffset - value[1].length - value[2].length, value[2].length);
            }
        }
        if ('childNodes' in node)
            node.childNodes.forEach(visit);
    }
    visit(parseFragment(raw, { sourceCodeLocationInfo: true }));
}

// Marked has already validated and balanced the destination. Recover the
// original spelling, before backslash escapes and angle brackets are removed.
function destination(raw: string, capture: RegExpExecArray, record: RecordRange, label?: string) {
    const value = capture[2];
    if (!value)
        return;
    const offset = raw.indexOf(value, raw.indexOf('[') + capture[1].length + 3);
    if (offset < 0)
        return;
    if (value.startsWith('<') && value.endsWith('>'))
        record(offset + 1, value.length - 2, label);
    else
        record(offset, value.length, label);
}

/** Ordered, non-overlapping UTF-16 ranges in the supplied, unnormalized source. */
export function imageDestinations(markdown: string, options: ILexOption = {}): IImageDestination[] {
    if (!markdown.includes('![') && !/<img[\s/>]/i.test(markdown))
        return [];
    const crlf: number[] = [];
    const text = markdown.replace(/\r\n?/g, (line, offset: number) => {
        if (line.length === 2)
            crlf.push(offset - crlf.length);
        return '\n';
    });
    const config = { ...DEFAULT_OPTIONS, ...options };
    const source = config.frontMatter ? frontMatter(text).src : text;
    const tokens = createBlockParser(config).lexer(source);
    const { link, reflink, nolink } = Lexer.rules.inline.gfm;
    const definition = definitionWithTabs(Lexer.rules.block.gfm.def);
    const used = new Set<string>();
    const definitions = new Set<string>();
    const ranges: { start: number; length: number; label?: string }[] = [];

    function walk(items: Token[], from: number, limit: number) {
        let inCode = false;
        for (const token of items) {
            const { raw } = token;
            const span = locate(text, raw, from, limit);
            if (!span)
                continue;
            from = span.end;
            const record: RecordRange = (offset, length, label) => {
                if (length > 0 && !/^data:/i.test(raw.slice(offset, offset + length)))
                    ranges.push({ start: span.at(offset), length, label });
            };
            if (token.type === 'html') {
                inCode = 'inRawBlock' in token && !!token.inRawBlock;
                if (!inCode)
                    htmlImages(raw, record);
            }
            else if (!inCode && token.type === 'image') {
                const inline = link.exec(raw);
                if (inline) {
                    destination(raw, inline, record);
                    continue;
                }
                const ref = reflink.exec(raw) ?? nolink.exec(raw);
                if (ref)
                    used.add((ref[2] || ref[1]).toLowerCase().replace(/\s+/g, ' '));
            }
            else if (token.type === 'def' && !definitions.has(token.tag)) {
                definitions.add(token.tag);
                const def = definition.exec(raw);
                if (def)
                    destination(raw, def, record, token.tag);
            }
            else if (!inCode && token.type === 'table') {
                const cells: Tokens.TableCell[] = token.header.concat(...token.rows);
                walk(cells.flatMap(cell => cell.tokens), span.start, span.end);
            }
            else if (!inCode && token.type === 'list') {
                walk(token.items, span.start, span.end);
            }
            else if (!inCode && 'tokens' in token && token.tokens) {
                walk(token.tokens, span.start, span.end);
            }
        }
    }
    walk(tokens, text.length - source.length, text.length);
    let removed = 0;
    const result: IImageDestination[] = [];
    for (const range of ranges.sort((a, b) => a.start - b.start)) {
        if (range.label && !used.has(range.label))
            continue;
        while (removed < crlf.length && crlf[removed] < range.start)
            removed++;
        const start = range.start + removed;
        const end = start + range.length;
        result.push({ src: markdown.slice(start, end), start, end });
    }
    return result;
}
