import type { GuestItem } from './contract.ts';

export const GUEST_ITEM_TOOL_MAX = 2_048;

export type GuestLinkItem = {
  kind: 'link';
  identifier: string;
  url?: string;
};

export type GuestToolItem = {
  kind: 'tool';
  tool: string;
  value: string;
};

export const isGuestLinkItem = (item: GuestItem | null): item is GuestLinkItem => (
  item !== null && item.kind === 'link'
);

export const isGuestToolItem = (item: GuestItem | null): item is GuestToolItem => (
  item !== null && item.kind === 'tool'
);
