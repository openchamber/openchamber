import type { IconName } from '@/components/icon/icons';
import { LEAD_BOT_ICONS, LEAD_BOT_KEYS } from '@/lib/leadAvatar';

export type LeadImageSource = { path: string; query: string; load?: () => Promise<Response> };

export type LeadIconAsset = { kind: 'sprite'; name: IconName } | { kind: 'png'; src: LeadImageSource; details?: LeadImageSource };

export type LeadIconPack = { id: string; name: string; tint: boolean; icons: ReadonlyMap<string, LeadIconAsset> };

export const builtInLeadIconPack: LeadIconPack = {
  id: 'openchamber',
  name: 'OpenChamber',
  tint: true,
  icons: new Map(LEAD_BOT_KEYS.map((key) => [key, { kind: 'sprite', name: LEAD_BOT_ICONS[key] }])),
};

export const findLeadIcon = (packs: readonly LeadIconPack[], icon: string): { pack: LeadIconPack; asset: LeadIconAsset } | null => {
  for (const pack of packs) {
    const asset = pack.icons.get(icon);
    if (asset) return { pack, asset };
  }
  return null;
};
