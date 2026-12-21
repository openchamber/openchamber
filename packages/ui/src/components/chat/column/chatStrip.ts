import { cn } from '@/lib/utils';

export const chatStripClass = (mobile: boolean): string => cn(
  'relative z-20 flex min-w-0 shrink-0 items-center justify-between gap-1 px-2.5 typography-meta',
  mobile ? 'h-9' : 'h-7',
);

export const CHAT_STRIP_BUTTON_CLASS = 'h-full min-w-0 cursor-pointer px-1.5 text-muted-foreground hover:text-foreground aria-pressed:text-foreground focus-visible:bg-none! focus-visible:underline underline-offset-4';
