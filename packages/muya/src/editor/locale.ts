import type I18n from '../i18n';

// Only refresh editor-owned labels. Rebuilding editable blocks detaches
// the composing text node and drops the current fold and search state.
export function refreshLocale(root: HTMLElement, i18n: I18n, previousDiagramLabel: string) {
    function attribute(selector: string, name: string, key: string) {
        const value = i18n.t(key);
        for (const node of root.querySelectorAll(selector))
            node.setAttribute(name, value);
    }

    function button(selector: string, key: string) {
        const label = i18n.t(key);
        for (const node of root.querySelectorAll(selector)) {
            node.setAttribute('aria-label', label);
            node.setAttribute('title', label);
        }
    }

    button('.mu-fold-toggle[aria-expanded=true]', 'Fold this section');
    button('.mu-fold-toggle[aria-expanded=false]', 'Unfold this section');
    button('.mu-copy-header-link', 'Copy anchor link to this heading');
    button('.mu-code-copy', 'Copy content');
    attribute('input.mu-task-list-checkbox', 'aria-label', 'To-do List');
    attribute('.mu-paragraph-content', 'empty-hint', 'Type / to insert...');
    attribute('.mu-language-input', 'hint', 'Input Language Identifier...');
    attribute('.mu-codeblock-content', 'frontMatter', 'Input Front Matter...');
    attribute('.mu-codeblock-content', 'math', 'Input Mathematical Formula...');
    attribute('.mu-inline-image', 'empty-text', 'Click to add an image');
    attribute('.mu-inline-image', 'fail-text', 'Load image failed');

    for (const node of root.querySelectorAll('.mu-math-render.mu-math-error'))
        node.textContent = `<${i18n.t('Invalid Mathematical Formula')}>`;
    for (const node of root.querySelectorAll('.mu-math-preview > .mu-empty'))
        node.textContent = `< ${i18n.t('Empty Mathematical Formula')} >`;
    for (const node of root.querySelectorAll('.mu-diagram-preview > .mu-empty'))
        node.textContent = `< ${i18n.t('Empty Diagram')} >`;
    for (const node of root.querySelectorAll('.mu-diagram-preview > .mu-diagram-error')) {
        if (node.firstChild instanceof Text)
            node.firstChild.data = `< ${i18n.t('Invalid Diagram Code')} >`;
    }
    for (const node of root.querySelectorAll('.mu-diagram-preview[aria-label]')) {
        if (node.getAttribute('aria-label') === previousDiagramLabel)
            node.setAttribute('aria-label', i18n.t('Diagram'));
    }
}
