import type Content from '../block/base/content';
import type Parent from '../block/base/parent';
import type { Muya } from '../muya';
import type { TState } from './types';
import { parseInline } from '../inline/parser/lexer';
import { tokensToInlineHtml, tokensToPlainText } from '../inline/projection';
import { getUniqueId } from '../utils';
import { generateGithubSlug } from '../utils/slug';

export interface ITocItem {
    content: string;
    contentHtml: string;
    lvl: number;
    slug: string;
    githubSlug: string;
}

interface IHeadingBlock extends Parent {
    meta: { level: number };
}

const slugCache = new WeakMap<Parent | TState, string>();

export function transferHeadingId(state: TState, block: Parent) {
    const id = slugCache.get(state);
    if (id !== undefined)
        slugCache.set(block, id);
}

export function stableSlug(block: Parent | TState): string {
    let slug = slugCache.get(block);
    if (slug == null) {
        slug = getUniqueId();
        slugCache.set(block, slug);
    }
    return slug;
}

export function resolveHeading(muya: Muya, slug: string): Parent | null {
    const page = muya.editor.scrollPage;
    if (!page)
        return null;
    for (const block of page.children.iterator()) {
        if (block.isParent() && slugCache.get(block) === slug)
            return block;
    }
    for (const { state, index } of page.pendingHeadings()) {
        if (slugCache.get(state) === slug) {
            const block = page.queryBlock([index]);
            return block?.isParent() ? block : null;
        }
    }
    return null;
}

export function getTOC(muya: Muya): ITocItem[] {
    const { scrollPage } = muya.editor;
    if (!scrollPage)
        return [];

    // Headings are tokenized outside a rendered block, so the reference
    // definitions a heading may link to (`[text][ref]`) have to be collected
    // here instead of from the block's own inline renderer.
    const labels = muya.editor.inlineEngine.collectReferenceDefinitions();

    const items: ITocItem[] = [];

    function add(blockName: string, text: string, level: number, slug: string) {
        // One token pass feeds both serializations so the outline's shown text
        // and its slug stay in step; `githubSlug` has to match the anchor id the
        // HTML export injects from `heading.textContent`.
        const { cjkEmphasis, superSubScript, footnote, texMathDollars, texMathGfm, texMathSingleBackslash, texMathDoubleBackslash, highlightSyntax, inlineDiff } = muya.options;
        const tokens = parseInline(text, {
            profile: blockName === 'atx-heading' ? 'atx-heading' : 'setext-heading',
            labels,
            options: { cjkEmphasis, superSubScript, footnote, texMathDollars, texMathGfm, texMathSingleBackslash, texMathDoubleBackslash, highlightSyntax, inlineDiff },
        });

        const content = tokensToPlainText(tokens).trim();
        const contentHtml = tokensToInlineHtml(tokens).trim();

        items.push({
            content,
            contentHtml,
            lvl: level,
            slug,
            githubSlug: generateGithubSlug(content),
        });
    }

    for (const node of scrollPage.children.iterator()) {
        const { blockName } = node;
        if (blockName !== 'atx-heading' && blockName !== 'setext-heading')
            continue;

        const block = node as IHeadingBlock;
        const head = block.children.head as Content | null;
        add(blockName, head?.text ?? '', block.meta.level, stableSlug(block));
    }
    for (const { state } of scrollPage.pendingHeadings())
        add(state.name, state.text, state.meta.level, stableSlug(state));

    return items;
}
