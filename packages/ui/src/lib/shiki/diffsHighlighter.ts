import { canUseWASM, EXTENSION_TO_FILE_FORMAT, registerCustomLanguage, setCustomExtension, type HighlighterTypes } from '@pierre/diffs';

import { LANGUAGE_RELATIVES } from './languageRelatives';

const canCompileHighlightsWasm = (): boolean => {
  if (!canUseWASM()) return false;

  // external: https://crbug.com/1378329 Chromium before 115 capped sync compilation at 4 KiB on the main thread.
  // Use a valid module with a 4 KiB custom section to test beyond that limit.
  const probe = new Uint8Array(8 + 3 + 4096);
  probe.set([0, 97, 115, 109, 1, 0, 0, 0, 0, 0x80, 0x20]);
  try {
    new WebAssembly.Module(probe);
    return true;
  } catch {
    return false;
  }
};

export const DIFFS_HIGHLIGHTER: HighlighterTypes = canCompileHighlightsWasm() ? 'highlights' : 'shiki-js';

const bloodExtensions = ['blood', 'Blood', 'BLOOD'];
registerCustomLanguage('blood', () => import('./blood/highlights.json'), bloodExtensions, 'highlights');
registerCustomLanguage('blood', async () => {
  const { default: grammar } = await import('./blood/blood.tmLanguage.json');
  return { default: [{ ...grammar, name: 'blood' }] };
}, bloodExtensions);

export const toDiffsLanguage = (lang: string | null): string | undefined => {
  if (!lang) return undefined;
  return DIFFS_HIGHLIGHTER === 'highlights' ? LANGUAGE_RELATIVES.get(lang) ?? lang : lang;
};

const FILE_NAME_LANGUAGES = {
  '.editorconfig': 'toml',
  '.gitmodules': 'toml',
  '.npmrc': 'toml',
};

if (DIFFS_HIGHLIGHTER === 'highlights') {
  for (const [extension, lang] of Object.entries(EXTENSION_TO_FILE_FORMAT)) {
    const alias = lang && LANGUAGE_RELATIVES.get(lang);
    if (alias) setCustomExtension(extension, alias);
  }
  for (const [name, lang] of Object.entries(FILE_NAME_LANGUAGES)) setCustomExtension(name, lang);
}
