import { getLanguageFromExtension } from '@/lib/toolHelpers';
import { FILE_TYPE_ICON_IDS } from '@/lib/fileTypeIconIds';
import { readBundledTextAsset } from '@/lib/runtime-fetch';
import fileTypeSpriteUrl from '../assets/icons/file-types/sprite.svg?url';

type ThemeVariant = 'light' | 'dark';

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

const fileNameIconMap: Record<string, string> = {
  dockerfile: 'docker',
  makefile: 'makefile',
  gnumakefile: 'makefile',
  'cmakelists.txt': 'cmake',
  'package-lock.json': 'npm',
  'yarn.lock': 'yarn',
  'pnpm-lock.yaml': 'pnpm',
  'bun.lock': 'bun',
  'bun.lockb': 'bun',
  'tsconfig.json': 'tsconfig',
  'jsconfig.json': 'jsconfig',
  '.gitignore': 'git',
  '.gitattributes': 'git',
  '.gitmodules': 'git',
  '.editorconfig': 'editorconfig',
  '.npmrc': 'npm',
  '.yarnrc': 'yarn',
  '.prettierrc': 'prettier',
  '.eslintrc': 'eslint',
  '.babelrc': 'babel',
};

const languageIconMap: Record<string, string> = {
  javascript: 'javascript',
  jsx: 'react',
  typescript: 'typescript',
  tsx: 'react_ts',
  html: 'html',
  handlebars: 'handlebars',
  twig: 'twig',
  liquid: 'liquid',
  css: 'css',
  scss: 'sass',
  sass: 'sass',
  less: 'less',
  stylus: 'stylus',
  json: 'json',
  yaml: 'yaml',
  toml: 'toml',
  xml: 'xml',
  ini: 'settings',
  properties: 'settings',
  bash: 'console',
  powershell: 'powershell',
  batch: 'console',
  python: 'python',
  ruby: 'ruby',
  erb: 'ruby',
  php: 'php',
  java: 'java',
  kotlin: 'kotlin',
  scala: 'scala',
  groovy: 'groovy',
  c: 'c',
  cpp: 'cpp',
  objectivec: 'objective-c',
  csharp: 'csharp',
  fsharp: 'fsharp',
  go: 'go',
  rust: 'rust',
  swift: 'swift',
  dart: 'dart',
  lua: 'lua',
  perl: 'perl',
  r: 'r',
  julia: 'julia',
  haskell: 'haskell',
  elixir: 'elixir',
  erlang: 'erlang',
  clojure: 'clojure',
  lisp: 'lisp',
  scheme: 'scheme',
  ocaml: 'ocaml',
  reason: 'reason',
  nim: 'nim',
  zig: 'zig',
  v: 'vlang',
  crystal: 'crystal',
  d: 'd',
  sql: 'database',
  graphql: 'graphql',
  solidity: 'solidity',
  nasm: 'assembly',
  nix: 'nix',
  hcl: 'terraform',
  puppet: 'puppet',
  latex: 'tex',
  bibtex: 'bibliography',
  markdown: 'markdown',
  asciidoc: 'asciidoc',
  text: 'document',
  vim: 'vim',
  makefile: 'makefile',
  cmake: 'cmake',
  diff: 'diff',
  prisma: 'prisma',
  protobuf: 'proto',
  thrift: 'document',
  wasm: 'webassembly',
  glsl: 'shader',
  hlsl: 'shader',
  cg: 'shader',
  apacheconf: 'settings',
  nginx: 'nginx',
};

const extensionIconMap: Record<string, string> = {
  yml: 'yaml',
  mdx: 'mdx',
  md: 'markdown',
  lock: 'lock',
  env: 'settings',
  zip: 'zip',
  tgz: 'zip',
  gz: 'zip',
  rar: 'zip',
  '7z': 'zip',
  png: 'image',
  jpg: 'image',
  jpeg: 'image',
  gif: 'image',
  svg: 'svg',
  webp: 'image',
  avif: 'image',
  bmp: 'image',
  ico: 'favicon',
  mp3: 'audio',
  wav: 'audio',
  flac: 'audio',
  ogg: 'audio',
  mp4: 'video',
  mov: 'video',
  avi: 'video',
  mkv: 'video',
  webm: 'video',
  pdf: 'pdf',
  doc: 'word',
  docx: 'word',
  ppt: 'powerpoint',
  pptx: 'powerpoint',
};

const fallbackIconName = 'document';

const selectVariantIconName = (iconName: string, variant: ThemeVariant): string => {
  if (!iconName) {
    return variant === 'light' ? `${fallbackIconName}_light` : fallbackIconName;
  }

  if (variant === 'light') {
    const lightName = iconName.endsWith('_light') ? iconName : `${iconName}_light`;
    return FILE_TYPE_ICON_IDS.has(lightName) ? lightName : iconName;
  }

  return iconName;
};

const isNonEmptyString = (value: unknown): value is string => {
  return typeof value === 'string' && value.trim().length > 0;
};

const resolveIconName = (filePath: string, extension?: string): string => {
  const normalizedPath = filePath.replace(/\\/g, '/');
  const fileName = normalizedPath.split('/').pop()?.toLowerCase() || '';

  if (fileNameIconMap[fileName]) {
    return fileNameIconMap[fileName];
  }
  if (fileName.startsWith('.env')) {
    return 'settings';
  }
  if (fileName.endsWith('.excalidraw.md')) {
    return 'excalidraw';
  }

  const language = getLanguageFromExtension(filePath);
  if (language && languageIconMap[language]) {
    return languageIconMap[language];
  }

  const normalizedExtension = isNonEmptyString(extension)
    ? extension.toLowerCase()
    : fileName.includes('.')
      ? fileName.split('.').pop()?.toLowerCase() || ''
      : '';

  if (normalizedExtension && extensionIconMap[normalizedExtension]) {
    return extensionIconMap[normalizedExtension];
  }

  if (normalizedExtension && FILE_TYPE_ICON_IDS.has(normalizedExtension)) {
    return normalizedExtension;
  }

  return fallbackIconName;
};

export const getFileTypeIconHref = (
  filePath: string,
  options?: { extension?: string; themeVariant?: ThemeVariant }
): string => {
  const resolvedBaseIconName = resolveIconName(filePath, options?.extension);
  const baseIconName = FILE_TYPE_ICON_IDS.has(resolvedBaseIconName) ? resolvedBaseIconName : fallbackIconName;
  const iconName = selectVariantIconName(baseIconName, options?.themeVariant || 'dark');
  ensureFileTypeSymbol(iconName);
  return `#${iconName}`;
};
