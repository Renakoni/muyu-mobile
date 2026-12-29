import type { MarkedExtension } from 'marked';
import { Tokenizer } from 'marked';

export function definitionWithTabs(pattern: RegExp) {
    return new RegExp(pattern.source.replace(/ (?=[*+])/g, '[ \\t]'), pattern.flags);
}

export default function referenceDefinitionTabs(): MarkedExtension {
    return {
        tokenizer: {
            def(src) {
                if (!/^ {0,3}\[/.test(src))
                    return false;

                // Marked 18.1.3 accepts only spaces at definition separators (#5968).
                // Keep its grammar and validation without rewriting tabs in titles or raw source.
                const { rules } = this;
                const tokenizer = new Tokenizer(this.options);
                tokenizer.rules = {
                    ...rules,
                    block: {
                        ...rules.block,
                        def: definitionWithTabs(rules.block.def),
                    },
                };
                return tokenizer.def(src) ?? false;
            },
        },
    };
}
