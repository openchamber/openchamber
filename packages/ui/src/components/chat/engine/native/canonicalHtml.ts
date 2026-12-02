export const canonicalHtml = (node: Node): string => {
    if (node.nodeType === 3) return (node.textContent ?? '').replace(/\s+/g, ' ');
    if (!(node instanceof Element)) return '';
    const element = node;
    if (element.hasAttribute('data-oc-island')) return [...element.childNodes].map(canonicalHtml).join('');
    const tag = element.tagName.toLowerCase();
    const attributes = [...element.attributes]
        .map((attribute) => `${attribute.name}="${attribute.value.replace(/\s+/g, ' ').trim()}"`)
        .sort();
    const children = [...element.childNodes].map(canonicalHtml).join('');
    return `<${tag}${attributes.length > 0 ? ` ${attributes.join(' ')}` : ''}>${children}</${tag}>`;
};

export const canonicalChildren = (node: Node): string => [...node.childNodes].map(canonicalHtml).join('');
