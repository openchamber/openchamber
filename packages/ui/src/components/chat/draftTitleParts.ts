const PROJECT = '{project}';

export function draftTitleParts(template: string) {
    const index = template.indexOf(PROJECT);
    if (index < 0) return null;
    const trailing = template.slice(index + PROJECT.length);
    const punctuation = trailing.match(/^\s*\p{P}+/u)?.[0] ?? '';
    return { before: template.slice(0, index), punctuation, after: trailing.slice(punctuation.length) };
}
