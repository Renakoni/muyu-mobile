import type { Muya } from '../muya';
import { getLinkInfo } from '../utils/getLinkInfo';
import { LINK_SELECTOR } from './linkMouseEvents';

export function prepareReadingLinks(container: HTMLElement): void {
    for (const link of container.querySelectorAll<HTMLElement>(`${LINK_SELECTOR}, a[href]`)) {
        const href = getLinkInfo(link)?.href ?? link.getAttribute('href');
        if (!href)
            continue;
        link.setAttribute('href', href);
        link.setAttribute('tabindex', '0');
        link.setAttribute('role', 'link');
    }
}

function getReadingImage(target: Element): HTMLImageElement | null {
    const image = target.closest<HTMLImageElement>('img');
    return image && !image.closest('button, [role="button"], .mu-icon') ? image : null;
}

export function attachReadingEvents(muya: Muya): () => void {
    const { domNode, eventCenter } = muya;
    let linkTimer: ReturnType<typeof setTimeout> | undefined;
    let press: { target: Element | null; x: number; y: number; time: number; cancelled: boolean } | undefined;
    const cancelLink = () => {
        clearTimeout(linkTimer);
        if (press)
            press.cancelled = true;
    };
    const attach = (type: string, handler: EventListener) => {
        eventCenter.attachDOMEvent(domNode, type, (event) => {
            if (muya.isReadOnly)
                handler(event);
        }, true);
    };
    const blockMutation = (event: Event) => {
        event.preventDefault();
        event.stopImmediatePropagation();
    };
    const targetFor = (element: Element) => element.closest<HTMLElement>(`${LINK_SELECTOR}, a[href]`) ?? getReadingImage(element);
    attach('pointerdown', (event) => {
        cancelLink();
        if (event instanceof PointerEvent && event.target instanceof Element) {
            press = {
                target: targetFor(event.target),
                x: event.clientX,
                y: event.clientY,
                time: event.timeStamp,
                cancelled: !event.isPrimary || event.button !== 0,
            };
        }
    });
    attach('pointermove', (event) => {
        if (press && event instanceof PointerEvent && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 8)
            cancelLink();
    });
    attach('pointercancel', cancelLink);
    eventCenter.attachDOMEvent(document, 'scroll', cancelLink, true);
    eventCenter.attachDOMEvent(document, 'selectionchange', () => {
        if (muya.isReadOnly && document.getSelection()?.isCollapsed === false)
            cancelLink();
    });
    const activate = (event: Event) => {
        if (!(event.target instanceof Element))
            return;
        // DiagramPreview owns activation, including links and PlantUML images inside it.
        if (event.target.closest('.mu-diagram-preview'))
            return;
        const start = press;
        press = undefined;
        cancelLink();
        const tap = event instanceof MouseEvent && event.detail <= 1 && event.button === 0
            && document.getSelection()?.isCollapsed !== false
            && (!start || (!start.cancelled && event.timeStamp - start.time < 500 && start.target === targetFor(event.target)));
        const link = event.target.closest<HTMLElement>(`${LINK_SELECTOR}, a[href]`);
        if (!link) {
            const image = getReadingImage(event.target);
            if (tap && image)
                eventCenter.emit('preview-image', { data: image.src });
            return;
        }
        event.preventDefault();
        event.stopImmediatePropagation();
        const href = link.getAttribute('href');
        const followLink = () => {
            if (muya.isReadOnly && domNode.isConnected && domNode.contains(link) && href === link.getAttribute('href')) {
                eventCenter.emit('format-click', {
                    event,
                    formatType: 'link',
                    data: getLinkInfo(link) ?? { href: link.getAttribute('href') },
                });
            }
        };
        if (event instanceof KeyboardEvent && !event.repeat && !event.isComposing)
            followLink();
        else if (tap)
            linkTimer = setTimeout(followLink, 300);
    };

    for (const type of ['beforeinput', 'paste', 'cut', 'drop', 'dragover'])
        attach(type, blockMutation);
    attach('click', activate);
    attach('dblclick', cancelLink);
    attach('keydown', (event) => {
        if (!(event instanceof KeyboardEvent))
            return;
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'a') {
            event.preventDefault();
            muya.selectAll();
        }
        else if (event.key === 'Enter') {
            activate(event);
        }
    });
    attach('contextmenu', (event) => {
        cancelLink();
        if (!(event.target instanceof Element))
            return;
        const link = event.target.closest<HTMLElement>(`${LINK_SELECTOR}, a[href]`);
        event.preventDefault();
        eventCenter.emit('reading-context-menu', {
            event,
            href: link ? (getLinkInfo(link)?.href ?? link.getAttribute('href')) : null,
            image: getReadingImage(event.target)?.src,
        });
    });
    // EventCenter owns DOM listener cleanup; only the delayed activation needs separate disposal.
    return cancelLink;
}
