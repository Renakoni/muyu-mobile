import type { ICodeBlockState, IDiagramMeta, IDiagramState } from '../../state/types';
import { firstWordOfInfo } from '..';

const DIAGRAM_TYPES = ['mermaid', 'plantuml', 'vega-lite', 'flowchart', 'sequence'] as const;

/**
 * The diagram type a fence language renders as, or null for a code language.
 * @param lang the first word of the fence info string
 * @param disablePlantuml hosts without a PlantUML service keep the original code fence
 */
export function diagramTypeOfLang(lang: string, disablePlantuml = false): IDiagramMeta['type'] | null {
    if (disablePlantuml && lang === 'plantuml')
        return null;
    return DIAGRAM_TYPES.find(type => type === lang) ?? null;
}

export function createFencedBlockState(
    info: string,
    text: string,
    fence: Pick<ICodeBlockState['meta'], 'fenceChar' | 'fenceLength'> | null,
    disablePlantuml?: boolean,
): ICodeBlockState | IDiagramState {
    const { fenceChar = '`', fenceLength = 3 } = fence ?? {};
    const length = fenceLength > 3 ? { fenceLength } : {};
    const type = diagramTypeOfLang(firstWordOfInfo(info), disablePlantuml);
    if (!type) {
        return {
            name: 'code-block',
            text,
            meta: { type: 'fenced', lang: info, fenceChar, ...length },
        };
    }

    const meta: IDiagramMeta = { type, lang: type === 'vega-lite' ? 'json' : 'yaml', ...length };
    if (info !== type)
        meta.info = info;
    if (fenceChar === '~')
        meta.fenceChar = fenceChar;
    return { name: 'diagram', text, meta };
}
