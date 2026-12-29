// Marked calls block start hooks with the entire remaining document for
// every paragraph. An empty line already ends the paragraph, so an opener
// beyond it cannot interrupt it. Leave the tokenizer's input untouched.
export function paragraphPrefix(src: string): string {
    const end = src.indexOf('\n\n');
    return end < 0 ? src : src.slice(0, end);
}
