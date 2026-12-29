import type Format from '../block/base/format';
import type { Muya } from '../muya';
import type { IRenderCursor } from '../selection/types';
import type { IParagraphState } from '../state/types';
import type { IHighlight, Labels } from './model/types';
import type { IReadingSpan } from './readingText';
import { prepareReadingLinks } from '../editor/readOnly';
import logger from '../utils/logger';
import { ASCII_PUNCTUATION } from '../utils/markdownEscape';
import { tokenizer } from './lexer';
import { profileForBlock } from './parser/profiles';
import { getReferenceDefinition, ReferenceDefinitionIndex } from './referenceDefinitions';
import Renderer from './renderer';
import { ImageMounts } from './resources/imageMounts';

const debug = logger('inlineEngine:');

class InlineEngine {
    private _labels: Labels = new Map();

    get labels(): Labels {
        return this._labels;
    }

    public renderer: Renderer;
    private _references = new ReferenceDefinitionIndex();

    constructor(public muya: Muya) {
        this.renderer = new Renderer(() => {
            const selected = muya.editor.selection?.image;
            return {
                root: muya.domNode,
                readOnly: muya.isReadOnly,
                disableHtml: muya.options.disableHtml,
                resolveImageSrc: muya.options.resolveImageSrc,
                softNewlineAsSpace: muya.options.softNewlineAsSpace,
                references: this.labels,
                selectedImage: selected ? { block: selected.block, range: { ...selected.imageInfo.token.range } } : null,
                translate: text => muya.i18n.t(text),
            };
        }, new ImageMounts(muya.domNode, () => muya.editor.scrollPage?.stagedBlock?.domNode));
    }

    private _tokenizer(block: Format, highlights: IHighlight[]) {
        const { options } = this.muya;
        const { text } = block;
        const { labels } = this;

        return tokenizer(text, { profile: profileForBlock(block.blockName), labels, options, highlights });
    }

    /** Invalidates pending and completed loads before repainting all image occurrences. */
    invalidateImageCache() {
        this.renderer.invalidateImages();

        const { scrollPage } = this.muya.editor;
        if (!scrollPage)
            return;

        for (const tree of [scrollPage, scrollPage.stagedBlock]) {
            tree?.breadthFirstTraverse((node) => {
                if (node.isContent())
                    node.update();
            });
        }
    }

    setImagePreview(src: string, preview: string): void {
        this.renderer.images.setPreview(src, preview);
    }

    dispose(): void {
        this.renderer.dispose();
    }

    /** Without `highlights`, the block keeps the search highlights it currently shows. */
    patch(block: Format, cursor?: IRenderCursor, highlights?: IHighlight[]) {
        this.collectReferenceDefinitions();
        const { domNode } = block;
        if (block.isParent())
            debug.error('Patch can only handle content block');

        const readOnly = this.muya.isReadOnly;
        const ranges = highlights ?? this.muya.editor.searchModule.renderedHighlights(block);
        const { text } = block;
        // Inline markup and automatic links require ASCII punctuation. Leave line
        // breaks, ignored final whitespace and highlights to the full renderer.
        if (text && !ranges.length && !ASCII_PUNCTUATION.test(text) && !/[\r\n\0]|[ \t]$/.test(text)) {
            const span = document.createElement('span');
            span.className = 'mu-plain-text';
            span.textContent = text;
            domNode!.replaceChildren(span);
            block.renderedSpans = readOnly ? [{ text, start: 0, end: text.length }] : undefined;
            return;
        }

        const tokens = this._tokenizer(block, ranges);
        const renderCursor = !readOnly && cursor?.block === block ? cursor : {};
        const readingSpans: IReadingSpan[] | undefined = readOnly ? [] : undefined;
        const html = this.renderer.output(tokens, block, renderCursor, readingSpans);
        domNode!.innerHTML = html;

        block.renderedSpans = readingSpans;
        if (readOnly)
            prepareReadingLinks(domNode!);
    }

    collectReferenceDefinitions(): Labels {
        this._labels = this._references.collect(this.muya.editor.transactions.candidateState, state => this.getLabelInfo(state));
        return this.labels;
    }

    getLabelInfo(blockOrState: Pick<IParagraphState, 'text'>) {
        return getReferenceDefinition(blockOrState);
    }
}

export default InlineEngine;
