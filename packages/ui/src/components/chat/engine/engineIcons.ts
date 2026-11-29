import { ensureSpriteSymbol } from '@/components/icon/iconSprite';
import type { IconName } from '@/components/icon/icons';

const SVG_NS = 'http://www.w3.org/2000/svg';

export const iconElement = (name: IconName, className: string): SVGSVGElement => {
    ensureSpriteSymbol(name);
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', className ? `remixicon ${className}` : 'remixicon');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS(SVG_NS, 'use');
    use.setAttribute('href', `#oc-${name}`);
    svg.appendChild(use);
    return svg;
};

export const toolIconName = (tool: string): IconName => {
    const name = tool.toLowerCase();
    if (name === 'edit' || name === 'patch' || name === 'str_replace') return 'pencil';
    if (name === 'write' || name === 'create') return 'file-edit';
    if (name === 'read' || name === 'view' || name === 'cat') return 'file-text';
    if (name === 'bash' || name === 'shell' || name === 'terminal') return 'terminal-box';
    if (name === 'ls' || name === 'list') return 'folder-6';
    if (name === 'grep' || name === 'search' || name === 'find') return 'menu-search';
    if (name === 'glob') return 'file-search';
    if (name === 'webfetch' || name === 'fetch') return 'global';
    return 'tools';
};
