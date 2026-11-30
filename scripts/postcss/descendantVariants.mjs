// Tailwind v4 writes group variants (group-hover, group-open, group-data-*,
// group-focus-within, ...) as `X:is(G *)`. Chromium cannot take a class out of
// that trailing `*`, so a state change on G invalidates G's whole subtree: a
// :hover moving from message to message restyled the whole message. The
// equivalent `G X` lets it restyle only elements that match X. Same matches,
// same specificity.

const COMBINATOR = /[\s>+~]/;

const closeParen = (text, open) => {
    let depth = 0;
    for (let index = open; index < text.length; index += 1) {
        const char = text[index];
        if (char === '\\') {
            index += 1;
        } else if (char === '(') {
            depth += 1;
        } else if (char === ')') {
            depth -= 1;
            if (depth === 0) return index;
        }
    }
    return -1;
};

// Top-level characters of `text`, skipping escapes and anything in brackets.
const topLevel = function* (text) {
    let depth = 0;
    for (let index = 0; index < text.length; index += 1) {
        const char = text[index];
        if (char === '\\') {
            index += 1;
            continue;
        }
        if (char === '(' || char === '[') depth += 1;
        else if (char === ')' || char === ']') depth -= 1;
        else if (depth === 0) yield [index, char];
    }
};

const splitTopLevel = (text) => {
    const parts = [];
    let start = 0;
    for (const [index, char] of topLevel(text)) {
        if (char === ',') {
            parts.push(text.slice(start, index));
            start = index + 1;
        }
    }
    parts.push(text.slice(start));
    return parts;
};

// `G *` with G one compound selector: the ancestor G, else null.
const ancestorOf = (argument) => {
    const trimmed = argument.trim();
    if (!trimmed.endsWith(' *')) return null;
    const ancestor = trimmed.slice(0, -2).trim();
    if (ancestor === '') return null;
    for (const [, char] of topLevel(ancestor)) if (COMBINATOR.test(char) || char === ',') return null;
    return ancestor;
};

const rewriteComplex = (complex) => {
    const leading = complex.match(/^\s*/)[0];
    const body = complex.slice(leading.length);
    let compoundEnd = body.length;
    for (const [index, char] of topLevel(body)) {
        if (COMBINATOR.test(char)) {
            compoundEnd = index;
            break;
        }
    }
    const compound = body.slice(0, compoundEnd);
    const rest = body.slice(compoundEnd);
    const found = [];
    let index = compound.indexOf(':is(');
    while (index !== -1) {
        const close = closeParen(compound, index + 3);
        if (close === -1) return complex;
        const ancestor = index > 0 && compound[index - 1] === '\\' ? null : ancestorOf(compound.slice(index + 4, close));
        if (ancestor) found.push({ start: index, end: close + 1, ancestor });
        index = compound.indexOf(':is(', close + 1);
    }
    // Two ancestors of X need not be ancestors of each other, so only a single
    // `:is(G *)` turns into a descendant selector.
    if (found.length !== 1) return leading + rewriteInside(compound) + rewriteInside(rest);
    const [{ start, end, ancestor }] = found;
    let subject = compound.slice(0, start) + compound.slice(end);
    if (subject === '' || subject.startsWith('::')) subject = `*${subject}`;
    return `${leading}${ancestor} ${rewriteInside(subject)}${rewriteInside(rest)}`;
};

// Rewrites the selector lists inside :is() and :where() of a compound.
const rewriteInside = (text) => {
    let out = '';
    let cursor = 0;
    const pattern = /:(is|where)\(/g;
    let match;
    while ((match = pattern.exec(text)) !== null) {
        if (match.index < cursor || (match.index > 0 && text[match.index - 1] === '\\')) continue;
        const open = match.index + match[0].length - 1;
        const close = closeParen(text, open);
        if (close === -1) break;
        out += text.slice(cursor, open + 1) + rewriteSelector(text.slice(open + 1, close)) + ')';
        cursor = close + 1;
        pattern.lastIndex = cursor;
    }
    return out + text.slice(cursor);
};

export const rewriteSelector = (selector) => splitTopLevel(selector).map(rewriteComplex).join(',');

export default function descendantVariants() {
    return {
        postcssPlugin: 'openchamber-descendant-variants',
        Rule(rule) {
            if (!rule.selector.includes(' *)')) return;
            const next = rewriteSelector(rule.selector);
            if (next !== rule.selector) rule.selector = next;
        },
    };
}
descendantVariants.postcss = true;
