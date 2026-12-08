import { defaultRemarkPlugins } from 'streamdown';
import type { Pluggable, Plugin } from 'unified';

export const strictTildes = { singleTilde: false } as const;
const gfmEntry = defaultRemarkPlugins.gfm as [Plugin, Record<string, unknown>];
export const remarkPluginsWithoutSingleTilde: Pluggable[] = [
  [gfmEntry[0], strictTildes],
  ...Object.values(defaultRemarkPlugins).filter((plugin) => plugin !== defaultRemarkPlugins.gfm),
];
