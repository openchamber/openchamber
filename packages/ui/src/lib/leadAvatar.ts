import type { IconName } from '@/components/icon/icons';
import { isHexColor } from '@/lib/colorPresets';

export const LEAD_BOT_KEYS = [
  'antenna', 'wizard', 'crown', 'halo', 'flag', 'bowler', 'horns', 'cat',
  'headphones', 'sprout', 'visor', 'cyclops', 'heart', 'bolt', 'antlers', 'tophat',
  'bear', 'bunny', 'chef', 'graduate', 'cowboy', 'signal', 'shades', 'glasses',
] as const;

export type LeadBotKey = (typeof LEAD_BOT_KEYS)[number];

export const LEAD_BOT_ICONS = {
  antenna: 'lead-bot-antenna',
  wizard: 'lead-bot-wizard',
  crown: 'lead-bot-crown',
  halo: 'lead-bot-halo',
  flag: 'lead-bot-flag',
  bowler: 'lead-bot-bowler',
  horns: 'lead-bot-horns',
  cat: 'lead-bot-cat',
  headphones: 'lead-bot-headphones',
  sprout: 'lead-bot-sprout',
  visor: 'lead-bot-visor',
  cyclops: 'lead-bot-cyclops',
  heart: 'lead-bot-heart',
  bolt: 'lead-bot-bolt',
  antlers: 'lead-bot-antlers',
  tophat: 'lead-bot-tophat',
  bear: 'lead-bot-bear',
  bunny: 'lead-bot-bunny',
  chef: 'lead-bot-chef',
  graduate: 'lead-bot-graduate',
  cowboy: 'lead-bot-cowboy',
  signal: 'lead-bot-signal',
  shades: 'lead-bot-shades',
  glasses: 'lead-bot-glasses',
} as const satisfies Record<LeadBotKey, IconName>;

export const LEAD_COLOR_KEYS = ['keyword', 'string', 'number', 'function', 'type'] as const;

export type LeadColorKey = (typeof LEAD_COLOR_KEYS)[number];

export const LEAD_NO_COLOR = 'none';

const isLeadColorKey = (value: string): value is LeadColorKey => LEAD_COLOR_KEYS.some((key) => key === value);

export const isLeadColor = (value: string): boolean => isLeadColorKey(value) || isHexColor(value);

export const leadColorValue = (color: string): string => (isLeadColorKey(color) ? `var(--syntax-${color})` : color);

export type LeadAvatar = { icon: LeadBotKey; color: string | null };

type StoredLeadAvatar = { icon: string; color?: string };

const isLeadBotKey = (value: string): value is LeadBotKey => LEAD_BOT_KEYS.some((key) => key === value);

const markHash = (at: number): number => {
  const text = String(at);
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
};

export const derivedLeadAvatar = (at: number): LeadAvatar => {
  const hash = markHash(at);
  return {
    icon: LEAD_BOT_KEYS[hash % LEAD_BOT_KEYS.length],
    color: LEAD_COLOR_KEYS[Math.floor(hash / LEAD_BOT_KEYS.length) % LEAD_COLOR_KEYS.length],
  };
};

const storedColor = (color: string | undefined, derived: string | null): string | null => {
  if (color === undefined || color === LEAD_NO_COLOR) return null;
  return isLeadColor(color) ? color.toLowerCase() : derived;
};

export const resolveLeadAvatar = (at: number, stored: StoredLeadAvatar | undefined): LeadAvatar => {
  const derived = derivedLeadAvatar(at);
  if (!stored) return derived;
  return {
    icon: isLeadBotKey(stored.icon) ? stored.icon : derived.icon,
    color: storedColor(stored.color, derived.color),
  };
};

export const shuffledLeadAvatar = (current: LeadAvatar, random: () => number): LeadAvatar => {
  const pairs = LEAD_BOT_KEYS.length * LEAD_COLOR_KEYS.length;
  const currentPair = LEAD_COLOR_KEYS.findIndex((color) => color === current.color) * LEAD_BOT_KEYS.length + LEAD_BOT_KEYS.indexOf(current.icon);
  const others = currentPair < 0 ? pairs : pairs - 1;
  let pick = Math.min(others - 1, Math.floor(random() * others));
  if (currentPair >= 0 && pick >= currentPair) pick += 1;
  return { icon: LEAD_BOT_KEYS[pick % LEAD_BOT_KEYS.length], color: LEAD_COLOR_KEYS[Math.floor(pick / LEAD_BOT_KEYS.length)] };
};
