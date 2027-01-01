import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useElementSize } from '@/hooks/useElementSize';
import { useMiddleShortenedText } from '@/hooks/useMiddleShortenedText';
import { useI18n } from '@/lib/i18n';
import { countShownQuickMessages, type QuickMessage } from '@/lib/quickMessages';
import { cn } from '@/lib/utils';

const CELL_CLASS = cn(
  'oc-control-focus relative flex h-8 min-w-0 cursor-pointer items-center justify-center rounded-md px-1 outline-none',
  'typography-meta text-muted-foreground transition-colors hover:bg-interactive-hover hover:text-foreground',
  'disabled:cursor-default disabled:opacity-50 disabled:hover:bg-transparent disabled:hover:text-muted-foreground',
  'data-[popup-open]:bg-interactive-hover data-[popup-open]:text-foreground',
);
const DIVIDER_CLASS = "before:absolute before:inset-s-0 before:h-3.5 before:border-s before:border-edge before:content-['']";

const MiddleShortenedName: React.FC<{ name: string; cellWidth: number }> = ({ name, cellWidth }) => {
  const [ref, shown] = useMiddleShortenedText<HTMLSpanElement>(name, cellWidth);
  return <span ref={ref} dir="auto" className="min-w-0 truncate">{shown}</span>;
};

const keepComposerFocus = (event: React.MouseEvent) => event.preventDefault();

export const QuickMessageLine: React.FC<{
  messages: readonly QuickMessage[];
  onPick: (message: QuickMessage) => void;
  onManage: () => void;
  manageLabel: string;
  disabled?: boolean;
  touch?: boolean;
  className?: string;
}> = ({ messages, onPick, onManage, manageLabel, disabled = false, touch = false, className }) => {
  const { t } = useI18n();
  const [ref, size] = useElementSize<HTMLDivElement>();
  const width = size?.width ?? 0;
  const shownCount = countShownQuickMessages(messages.length, width);
  const shown = messages.slice(0, shownCount);
  const rest = messages.slice(shownCount);
  const manageWidth = touch ? 44 : 36;
  const cellWidth = shownCount > 0 ? Math.floor((width - manageWidth - (rest.length > 0 ? 72 : 0)) / shownCount) - 12 : 0;
  const height = touch ? 'h-11' : undefined;

  return (
    <div ref={ref} role="group" aria-label={t('settings.page.quickMessages.title')} data-quick-messages="" className={cn('flex w-full min-w-0 items-center', touch ? 'min-h-11' : 'min-h-8', className)}>
      {shown.map((message, index) => (
        <Tooltip key={message.id}>
          <TooltipTrigger asChild>
            <button
              type="button"
              disabled={disabled}
              aria-label={message.name}
              onMouseDown={keepComposerFocus}
              onClick={() => onPick(message)}
              className={cn(CELL_CLASS, height, 'flex-1 basis-0', index > 0 && DIVIDER_CLASS)}
            >
              <MiddleShortenedName name={message.name} cellWidth={cellWidth} />
            </button>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={6} className="max-w-[min(340px,90vw)]">
            <span dir="auto" className="block font-medium">{message.name}</span>
            <span dir="auto" className="line-clamp-6 whitespace-pre-wrap break-words text-muted-foreground">{message.text}</span>
          </TooltipContent>
        </Tooltip>
      ))}
      {shownCount > 0 && rest.length > 0 ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" disabled={disabled} className={cn(CELL_CLASS, height, DIVIDER_CLASS, 'w-[72px] shrink-0 whitespace-nowrap')}>
              {t('chat.quickMessages.more', { count: rest.length })}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="end" constrainToMain className="max-h-[min(24rem,var(--available-height))] w-80 max-w-[calc(100vw-2rem)] overflow-y-auto">
            {rest.map((message) => (
              <DropdownMenuItem key={message.id} onClick={() => onPick(message)} className="flex-col items-start gap-0">
                <span dir="auto" className="w-full truncate">{message.name}</span>
                <span dir="auto" className="line-clamp-2 w-full break-words typography-meta text-muted-foreground">{message.text}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      {shownCount > 0 ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <button type="button" aria-label={manageLabel} onClick={onManage} className={cn(CELL_CLASS, height, DIVIDER_CLASS, 'shrink-0', touch ? 'w-11' : 'w-9')}>
              <Icon name="equalizer-2" className="size-4" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={6}>{manageLabel}</TooltipContent>
        </Tooltip>
      ) : null}
    </div>
  );
};
