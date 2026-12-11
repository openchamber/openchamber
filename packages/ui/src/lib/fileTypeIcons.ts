import { fileTypeIconName, type ThemeVariant } from '@/lib/fileTypeIconName';
import { FILE_TYPE_ICON_IDS } from '@/lib/fileTypeIconIds';
import { readBundledTextAsset } from '@/lib/runtime-fetch';
import fileTypeSpriteUrl from '../assets/icons/file-types/sprite.svg?url';

const FILE_TYPE_SPRITE_ROOT_ID = 'oc-file-type-icon-sprite-root';

const hasDocument = (): boolean => typeof document !== 'undefined';

const SVG_NS = 'http://www.w3.org/2000/svg';

let readSprite = (): Promise<string> => readBundledTextAsset(new URL(fileTypeSpriteUrl, import.meta.url).href);

export const setFileTypeSpriteReader = (read: () => Promise<string>): void => {
  readSprite = read;
};

let symbolMarkup: Map<string, string> | null = null;
let spriteRequested = false;
const pendingSymbols = new Set<string>();
const mountedSymbols = new Set<string>();

type SpriteMount = { sprite: SVGSVGElement; paintDefs: SVGDefsElement };

let spriteMount: SpriteMount | null = null;

const indexSprite = (spriteContent: string): Map<string, string> => {
  const index = new Map<string, string>();
  for (const match of spriteContent.matchAll(/<symbol id="([^"]+)"[\s\S]*?<\/symbol>/g)) {
    index.set(match[1], match[0]);
  }
  return index;
};

const adoptSpriteRoot = (root: HTMLElement): SpriteMount | null => {
  const sprite = root.querySelector('svg');
  const paintDefs = root.lastElementChild?.querySelector('defs');
  if (!sprite || !paintDefs || sprite.parentElement !== root) return null;
  for (const symbol of sprite.querySelectorAll('symbol')) mountedSymbols.add(symbol.id);
  return { sprite, paintDefs };
};

const mountSpriteRoot = (): SpriteMount => {
  const existing = document.getElementById(FILE_TYPE_SPRITE_ROOT_ID);
  const adopted = existing ? adoptSpriteRoot(existing) : null;
  if (adopted) return adopted;
  existing?.remove();
  const root = document.createElement('div');
  root.id = FILE_TYPE_SPRITE_ROOT_ID;
  root.setAttribute('aria-hidden', 'true');
  root.style.position = 'absolute';
  root.style.width = '0';
  root.style.height = '0';
  root.style.overflow = 'hidden';
  const sprite = document.createElementNS(SVG_NS, 'svg');
  sprite.style.display = 'none';
  const holder = document.createElementNS(SVG_NS, 'svg');
  holder.setAttribute('width', '0');
  holder.setAttribute('height', '0');
  const paintDefs = document.createElementNS(SVG_NS, 'defs');
  holder.appendChild(paintDefs);
  root.append(sprite, holder);
  document.body.appendChild(root);
  return { sprite, paintDefs };
};

const mountSymbol = (id: string, index: Map<string, string>): void => {
  spriteMount ??= mountSpriteRoot();
  if (mountedSymbols.has(id)) return;
  const markup = index.get(id);
  if (!markup) return;
  mountedSymbols.add(id);
  for (const reference of markup.matchAll(/href="#([^"]+)"/g)) {
    if (index.has(reference[1])) mountSymbol(reference[1], index);
  }
  const template = document.createElementNS(SVG_NS, 'svg');
  template.innerHTML = markup;
  for (const server of template.querySelectorAll('linearGradient, radialGradient, clipPath, mask, pattern, filter')) {
    spriteMount.paintDefs.appendChild(server);
  }
  spriteMount.sprite.append(...Array.from(template.childNodes));
};

const loadSprite = (): void => {
  if (spriteRequested || !hasDocument()) {
    return;
  }
  spriteRequested = true;
  void readSprite().then((spriteContent) => {
    const index = indexSprite(spriteContent);
    if (index.size === 0) throw new Error('the icon sprite holds no symbols');
    return index;
  }).then(
    (index) => {
      symbolMarkup = index;
      if (!hasDocument()) return;
      for (const id of pendingSymbols) mountSymbol(id, index);
      pendingSymbols.clear();
    },
    (error) => {
      spriteRequested = false;
      console.warn('[file-type-icons] failed to load the icon sprite', error);
    },
  );
};

export const ensureFileTypeSymbol = (id: string): void => {
  if (!hasDocument() || !FILE_TYPE_ICON_IDS.has(id)) return;
  if (symbolMarkup) {
    mountSymbol(id, symbolMarkup);
    return;
  }
  pendingSymbols.add(id);
  loadSprite();
};

let preloadScheduled = false;

export const preloadFileTypeSprite = (): void => {
  if (preloadScheduled || typeof window === 'undefined') {
    return;
  }
  preloadScheduled = true;
  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(loadSprite, { timeout: 3_000 });
  } else {
    window.setTimeout(loadSprite, 1_000);
  }
};

export const getFileTypeIconHref = (
  filePath: string,
  options?: { extension?: string; themeVariant?: ThemeVariant }
): string => {
  const iconName = fileTypeIconName(filePath, options);
  ensureFileTypeSymbol(iconName);
  return `#${iconName}`;
};
