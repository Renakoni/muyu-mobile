import type { Muya } from '../../muya';
import type { TState } from '../../state/types';
import type { Nullable } from '../../types';
import type Content from '../base/content';
import type TreeNode from '../base/treeNode';
import type { IConstructor, TBlockPath } from '../types';
import { BLOCK_DOM_PROPERTY } from '../../config';
import { transferHeadingId } from '../../state/getTOC';
import { isAnyListState, isTableState } from '../../state/types';
import { ChangeSource } from '../../types';
import { getDefer, isHTMLElement, isMouseEvent } from '../../utils';
import logger from '../../utils/logger';
import Parent from '../base/parent';
import TaskListCheckbox from '../gfm/taskListCheckbox';

const debug = logger('scrollpage:');
const BATCH_SIZE = 256;

interface IBlurFocus {
    blur: Nullable<Content>;
    focus: Nullable<Content>;
}

export class ScrollPage extends Parent {
    private _blurFocus: IBlurFocus = { blur: null, focus: null };

    // The model already contains the entire document. Only this view's
    // unmounted suffix is deferred. Edits to the prefix can change its length.
    private _pending: TState[] = [];
    private _staged?: Parent;
    private _frame: number | undefined;
    private _timer: number | undefined;
    private _completion?: ReturnType<typeof getDefer<boolean>>;

    static override blockName = 'scrollpage';

    private static _registeredBlocks = new Map<string, IConstructor<Parent>>();

    static register(Block: IConstructor<TreeNode>) {
        const { blockName } = Block;
        this._registeredBlocks.set(blockName, Block as IConstructor<Parent>);
    }

    // Requires registerBlocks() during editor initialization; unknown names warn and cannot be created.
    static loadBlock(blockName: string): IConstructor<Parent> {
        const block = this._registeredBlocks.get(blockName);

        if (!block)
            debug.warn(`block:${blockName} is not existed.`);

        return block as IConstructor<Parent>;
    }

    static create(muya: Muya, state: TState[], progressive = false) {
        const scrollPage = new ScrollPage(muya, progressive);
        scrollPage._mount(state);
        scrollPage.parent!.domNode!.appendChild(scrollPage.domNode!);

        return scrollPage;
    }

    override get path() {
        return [];
    }

    constructor(muya: Muya, private readonly _progressive = false) {
        super(muya);
        // muya is not extends Parent, but it is the parent of scrollPage.
        // ScrollPage is the tree root; widening the base `TreeNode.parent`
        // declaration would ripple to every node, so spell out the boundary.
        // eslint-disable-next-line no-restricted-syntax
        this.parent = muya as unknown as Parent;
        this.tagName = 'div';
        this.classList = ['mu-container'];

        this.createDomNode();
        this._listenDomEvent();
    }

    override getState() {
        debug.warn('You can never call `getState` in scrollPage');

        return {} as TState;
    }

    private _listenDomEvent() {
        const { eventCenter } = this.muya;
        const { domNode } = this;

        eventCenter.attachDOMEvent(domNode!, 'click', this._clickHandler.bind(this));
        if (this._progressive) {
            const root = this.muya.domNode;
            const doc = root.ownerDocument;
            // Select All starts on the editing root or, without editing focus,
            // the body. A word selection or drag starts on the content itself.
            eventCenter.attachDOMEvent(doc, 'selectstart', (event) => {
                if (!this.isMounting || event.defaultPrevented)
                    return;
                if (this.muya.isReadOnly && event.target === doc.body) {
                    // A freshly opened reader has no range until the first Ctrl+A.
                    const owner = doc.getSelection()?.anchorNode ?? doc.activeElement;
                    if (owner !== doc.body && !root.contains(owner))
                        return;
                }
                else if (event.target !== root) {
                    return;
                }
                this.finishMount();
            });
        }
        eventCenter.attachDOMEvent(this.muya.domNode, 'keydown', (event) => {
            if (!this.isMounting || !(event instanceof KeyboardEvent))
                return;
            if (((event.key === 'End' || event.key.toLowerCase() === 'a') && (event.ctrlKey || event.metaKey))
                || (event.key === 'ArrowDown' && event.metaKey)) {
                this.finishMount();
            }
        }, true);
    }

    get isMounting() {
        return this._pending.length > 0;
    }

    // A staged container can change presentation with the page, but is not
    // part of the selectable tree until all of its rows or items are ready.
    get stagedBlock() {
        return this._staged;
    }

    get pendingMount() {
        if (!this.isMounting)
            return null;
        this._completion ??= getDefer<boolean>();
        return this._completion.promise;
    }

    * pendingHeadings() {
        const last = this.length() + this._pending.length - 1;
        for (let i = this._pending.length - 1; i >= 0; i--) {
            const state = this._pending[i];
            if (state.name === 'atx-heading' || state.name === 'setext-heading')
                yield { state, index: last - i };
        }
    }

    private _buildBlock(state: TState, deadline: number): Parent | null {
        // Always materialize the first block so open has an editing target.
        // Later compound blocks can span frames without exposing partial tables
        // or lists to selection, clipboard and structural edits.
        if (isAnyListState(state) || isTableState(state)) {
            const width = isTableState(state) ? state.children[0]?.children.length || 1 : 1;
            const count = Math.max(1, Math.floor(BATCH_SIZE / width));
            if (this._staged || (deadline !== Infinity && state.children.length > count)) {
                const block: Parent = this._staged ??= ScrollPage.loadBlock(state.name).create(this.muya, { ...state, children: [] });
                const parent = isTableState(state) ? block.firstChild as Parent : block;
                const children: Parent[] = [];
                let index = parent.length();
                do {
                    const child = state.children[index++];
                    children.push(ScrollPage.loadBlock(child.name).create(this.muya, child));
                } while (index < state.children.length && children.length < count && performance.now() < deadline);
                parent.append(...children);
                if (index < state.children.length)
                    return null;
                this._staged = undefined;
                return block;
            }
        }
        return ScrollPage.loadBlock(state.name).create(this.muya, state);
    }

    private _appendBatch(deadline: number) {
        const blocks: Parent[] = [];
        // A cold first render can use the entire frame on one paragraph.
        // Keep a screen of neighbours available for immediate native selection.
        const minimum = this.children.head ? 1 : 24;
        while (this.isMounting && blocks.length < BATCH_SIZE) {
            const state = this._pending[this._pending.length - 1];
            const block = this._buildBlock(state, this.children.head || blocks.length ? deadline : Infinity);
            if (!block)
                break;
            this._pending.pop();
            if (state.name === 'atx-heading' || state.name === 'setext-heading')
                transferHeadingId(state, block);
            blocks.push(block);
            if (deadline !== Infinity && blocks.length >= minimum && performance.now() >= deadline)
                break;
        }
        if (blocks.length)
            this.append(...blocks);
    }

    private _mount(state: TState[]) {
        this._pending = state.slice().reverse();
        if (this._progressive)
            this._mountFrame();
        else
            this.finishMount();
        if (this.isMounting)
            this.domNode!.setAttribute('aria-busy', 'true');
    }

    private _mountFrame = () => {
        this._cancelScheduledBatch();
        // A full-tree request can afford larger batches to avoid repeatedly
        // laying out all preceding siblings. Continue to yield between them.
        const budget = this._completion && !this._staged ? 24 : 8;
        this.muya.runDocumentUpdate(() => this._appendBatch(performance.now() + budget));
        if (this.isMounting) {
            this._frame = requestAnimationFrame(this._mountFrame);
            // A newly created WebView may process messages for seconds before
            // its first paint. Keep images and pending searches moving meanwhile.
            // Detached rows need no paint. Let a waiting search continue in the
            // next task, still yielding to input between small batches.
            this._timer = window.setTimeout(this._mountFrame, this._completion && this._staged ? 0 : 50);
        }
        else {
            this.cancelMount();
        }
    };

    private _cancelScheduledBatch() {
        if (this._frame !== undefined)
            cancelAnimationFrame(this._frame);
        this._frame = undefined;
        window.clearTimeout(this._timer);
        this._timer = undefined;
    }

    cancelMount() {
        this._cancelScheduledBatch();
        this._completion?.resolve(!this.isMounting);
        this._completion = undefined;
        this._staged = undefined;
        this._pending = [];
        this.domNode!.removeAttribute('aria-busy');
    }

    /** A selection or jump may address an unmounted block before the next paint. */
    finishMount(through = Infinity) {
        if (!this.isMounting)
            return;
        this.muya.runDocumentUpdate(() => {
            while (this.isMounting && this.length() <= through)
                this._appendBatch(Infinity);
        });
        if (!this.isMounting)
            this.cancelMount();
    }

    updateState(state: TState[]) {
        this.cancelMount();
        this.muya.ui.hideAllFloatTools();
        this.empty();
        this._mount(state);
    }

    /** One undo step, preserving adjacent block instances; the caller restores the replacement's selection. */
    replaceBlock(block: Parent, states: TState[]): Parent[] {
        const { muya } = this;
        return muya.transact(() => {
            muya.ui.hideAllFloatTools();
            const replacements = states.map(state => ScrollPage.loadBlock(state.name).create(muya, state));
            for (const replacement of replacements)
                this.insertBefore(replacement, block);
            block.remove();
            return replacements;
        });
    }

    queryBlock(path: TBlockPath) {
        if (path.length === 0)
            return this;

        const p = path.shift() as number;
        if (p >= this.length() && p < this.length() + this._pending.length)
            this.finishMount(p);
        const block = this.find(p) as Parent & { queryBlock: (p: TBlockPath) => Parent | Content | undefined };
        return block && path.length ? block.queryBlock(path) : block;
    }

    updateRefLinkAndImage(label: string) {
        // Labels match case-insensitively with whitespace runs collapsed
        // (CommonMark), and may contain regex metacharacters such as `c++`.
        const pattern = label
            .trim()
            .split(/\s+/)
            .map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
            .join('\\s+');
        const REG = new RegExp(`\\[\\s*${pattern}\\s*\\](?!:)`, 'i');

        this.breadthFirstTraverse((node) => {
            if (node.isContent() && REG.test(node.text))
                node.update();
        });
    }

    handleBlurFromContent(block: Content) {
        this._blurFocus.blur = block;
        requestAnimationFrame(this._updateActiveStatus);
    }

    handleFocusFromContent(block: Content) {
        this._blurFocus.focus = block;
        requestAnimationFrame(this._updateActiveStatus);
    }

    private _updateActiveStatus = () => {
        if (this.muya.isReadOnly) {
            this._blurFocus = { blur: null, focus: null };
            return;
        }
        const { blur, focus } = this._blurFocus;

        if (blur == null && focus == null)
            return;

        let needBlurBlocks: Parent[] = [];
        let needFocusBlocks: Parent[] = [];
        let block;

        if (blur && focus) {
            needFocusBlocks = focus.getAncestors();
            block = blur.parent;
            while (block && block.isParent && block.isParent() && !needFocusBlocks.includes(block)) {
                needBlurBlocks.push(block);
                block = block.parent;
            }
        }
        else if (blur) {
            needBlurBlocks = blur.getAncestors();
        }
        else if (focus) {
            needFocusBlocks = focus.getAncestors();
        }

        if (needBlurBlocks.length) {
            needBlurBlocks.forEach((b) => {
                b.active = false;
            });
        }

        if (needFocusBlocks.length) {
            needFocusBlocks.forEach((b) => {
                b.active = true;
            });
        }

        this._blurFocus = {
            blur: null,
            focus: null,
        };
    };

    // Create a new paragraph if click the blank area in editor.
    private _clickHandler(event: Event) {
        if (!isHTMLElement(event.target))
            return;

        // Use the page listener so discarded task items cannot hold on to the
        // editor or act on a replacement document.
        const target: TreeNode | undefined = event.target[BLOCK_DOM_PROPERTY];
        if (target instanceof TaskListCheckbox)
            return target.handleClick(event);

        if (!this.muya.isReadOnly && target === this && isMouseEvent(event)) {
            const lastChild = this.lastChild as Parent;
            const lastContentBlock = lastChild.lastContentInDescendant()!;
            const { clientY } = event;
            const lastChildDom = lastChild.domNode;
            const { bottom } = lastChildDom!.getBoundingClientRect();

            if (clientY > bottom && !this.isMounting) {
                if (
                    lastChild.blockName === 'paragraph'
                    && lastContentBlock.text === ''
                ) {
                    lastContentBlock.setCursor(0, 0);
                }
                else {
                    const state = {
                        name: 'paragraph',
                        text: '',
                    };
                    const newNode = ScrollPage.loadBlock(state.name).create(
                        this.muya,
                        state,
                    );
                    this.append(newNode, ChangeSource.User);
                    const cursorBlock = newNode.lastContentInDescendant();
                    cursorBlock.setCursor(0, 0, true);
                }
            }
        }
    }
}
