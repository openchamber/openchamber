import React from 'react';
import { parseGuestIconRef, type GuestInlineWidgetAction, type GuestInlineWidgetPart, type GuestTone } from '@openchamber/sdk';

import { useChatColumnIdentity, useChatSessionSelection, useChatTranscriptDirectory } from '@/components/chat/chatColumnSession';
import { Icon } from '@/components/icon/Icon';
import { ensureSpriteSymbol } from '@/components/icon/iconSprite';
import type { IconName } from '@/components/icon/icons';
import { DIRECTIONAL_ICONS } from '@/components/icon/directionalIcons';
import { ExtensionLeadIcon } from '@/components/session/LeadAvatarIcon';
import { toast } from '@/components/ui';
import { useGuestBlockPopoverStore } from '@/lib/guests/block-popover';
import { isGuestIconName, resolveGuestIconName } from '@/lib/guests/icon';
import { useInlineWidgetSpec } from '@/hooks/useInlineWidgetSpec';
import { useTableRemeasure } from '@/hooks/useTableRemeasure';
import { loadInlineWidgetContent, runInlineWidgetServiceAction, useInlineWidgetContentStore } from '@/lib/guests/inline-widget-content';
import { inlineWidgetClaimKey, type GuestInlineWidgetClaim } from '@/lib/guests/inline-widgets';
import { useChatGuestScope } from '@/lib/guests/machine-scope-context';
import { guestInWindow, machineOfGuest } from '@/lib/guests/machine-store';
import { useI18n } from '@/lib/i18n';
import { nodeDirectoryKey } from '@/lib/locations/location';
import { INTERACTIVE_REFERENCE_CHIP_CLASS, INLINE_REFERENCE_CHIP_CLASS, REFERENCE_CHIP_LABEL_CLASS } from '@/lib/messages/inlineMessageLinks';
import { cn } from '@/lib/utils';

const TEXT_TONE_CLASS = {
  neutral: 'text-muted-foreground',
  info: 'text-status-info',
  success: 'text-status-success',
  warning: 'text-status-warning',
  error: 'text-status-error',
} satisfies Record<GuestTone, string>;

const BADGE_TONE_CLASS = {
  neutral: 'bg-foreground/5 text-muted-foreground',
  info: 'bg-[var(--status-info-background)] text-status-info',
  success: 'bg-[var(--status-success-background)] text-status-success',
  warning: 'bg-[var(--status-warning-background)] text-status-warning',
  error: 'bg-[var(--status-error-background)] text-status-error',
} satisfies Record<GuestTone, string>;

const BORDER_TONE_CLASS = {
  neutral: '',
  info: 'border-[var(--status-info-border)]',
  success: 'border-[var(--status-success-border)]',
  warning: 'border-[var(--status-warning-border)]',
  error: 'border-[var(--status-error-border)]',
} satisfies Record<GuestTone, string>;

const ICON_CLASS = 'size-[1.1em] shrink-0';

// external: https://github.com/bubkoo/html-to-image/blob/v1.11.13/src/clone-node.ts html-to-image copies a sprite symbol into an image only for a <use> with xlink:href.
function SpriteIcon({ name }: { name: IconName }) {
  ensureSpriteSymbol(name);
  return (
    <svg className={cn('remixicon', ICON_CLASS)} viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" data-directional={DIRECTIONAL_ICONS.has(name) ? '' : undefined}>
      <use href={`#oc-${name}`} xlinkHref={`#oc-${name}`} />
    </svg>
  );
}

function WidgetIcon({ icon, directory }: { icon: string; directory: string }) {
  const fallback = <SpriteIcon name={resolveGuestIconName(icon)} />;
  if (isGuestIconName(icon)) return fallback;
  if (!parseGuestIconRef(icon)) return fallback;
  return <ExtensionLeadIcon directory={directory} icon={icon} className={ICON_CLASS} fallback={<SpriteIcon name="apps" />} />;
}

type PartProps = {
  part: GuestInlineWidgetPart;
  directory: string;
  busy: boolean;
  shrinks: boolean;
  onAction: ((action: GuestInlineWidgetAction, event: React.SyntheticEvent<HTMLElement>) => void) | null;
};

function WidgetPart({ part, directory, busy, shrinks, onAction }: PartProps) {
  if ('icon' in part) return <WidgetIcon icon={part.icon} directory={directory} />;
  if ('text' in part) {
    return <span className={cn(shrinks ? REFERENCE_CHIP_LABEL_CLASS : 'shrink-0 leading-normal', part.tone && TEXT_TONE_CLASS[part.tone], part.mono && 'font-mono')}>{part.text}</span>;
  }
  if ('badge' in part) {
    return <span className={cn('shrink-0 rounded-full px-1.5 text-[0.85em] font-medium leading-normal', BADGE_TONE_CLASS[part.tone])}>{part.badge}</span>;
  }
  if ('progress' in part) {
    const { value, max } = part.progress;
    const share = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
    return (
      <span role="progressbar" aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.min(value, max)} className="inline-block h-1 w-10 shrink-0 overflow-hidden rounded-full bg-foreground/10">
        <span className="block h-full rounded-full bg-primary transition-[width]" style={{ width: `${share}%` }} />
      </span>
    );
  }
  const { icon, label, title, action } = part.button;
  const content = <>
    {busy && 'service' in action ? <Icon name="loader-4" className={cn(ICON_CLASS, 'animate-spin')} /> : icon ? <WidgetIcon icon={icon} directory={directory} /> : null}
    {label ? <span className={REFERENCE_CHIP_LABEL_CLASS}>{label}</span> : null}
  </>;
  if (!onAction) return <span className="inline-flex shrink-0 items-center gap-0.5" title={title}>{content}</span>;
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      disabled={busy && 'service' in action}
      className="oc-inline-widget-button -my-px inline-flex shrink-0 cursor-pointer items-center gap-0.5 rounded px-0.5 text-muted-foreground transition-colors hover:text-foreground focus-visible:text-foreground disabled:cursor-default disabled:opacity-70"
      onClick={(event) => onAction(action, event)}
      onAuxClick={(event) => event.stopPropagation()}
    >
      {content}
    </button>
  );
}

const isPlainClick = (event: React.MouseEvent) => event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

const iconDirectoryOf = (guestId: string): string => {
  const nodeId = machineOfGuest(guestId);
  return nodeId ? nodeDirectoryKey(nodeId, '/') : '';
};

type WidgetSegment = { button: boolean; items: { part: GuestInlineWidgetPart; index: number }[] };

const segmentsOf = (parts: readonly GuestInlineWidgetPart[], label: string): WidgetSegment[] => {
  const segments: WidgetSegment[] = [];
  for (const [index, part] of parts.entries()) {
    const button = 'button' in part;
    const last = segments.at(-1);
    if (last && !button && !last.button) last.items.push({ part, index });
    else segments.push({ button, items: [{ part, index }] });
  }
  if (segments.every((segment) => segment.button)) segments.unshift({ button: false, items: [{ part: { text: label }, index: -1 }] });
  return segments;
};

type InlineWidgetProps = {
  claim: GuestInlineWidgetClaim;
  sessionId?: string;
  inert?: boolean;
  onOpenLink?: (event: React.MouseEvent<HTMLAnchorElement>) => void;
  onAuxLink?: (event: React.MouseEvent<HTMLAnchorElement>) => void;
  openUrl: (url: string) => void;
};

export function InlineWidget({ claim, sessionId, inert = false, onOpenLink, onAuxLink, openUrl }: InlineWidgetProps) {
  const { t } = useI18n();
  const widget = useInlineWidgetSpec(claim, !inert);
  const key = inlineWidgetClaimKey(claim);
  const busy = useInlineWidgetContentStore((state) => state.busy.has(key));
  const mainRef = React.useRef<HTMLElement | null>(null);
  const selection = useChatSessionSelection();
  const transcriptDirectory = useChatTranscriptDirectory();
  const scope = useChatGuestScope();
  const columnId = useChatColumnIdentity();
  const chatSessionId = sessionId ?? selection.sessionId;
  const chatDirectory = transcriptDirectory ?? scope?.directory ?? null;
  const directory = iconDirectoryOf(claim.rule.guestId);
  const { link } = claim;
  useTableRemeasure(`${inlineWidgetClaimKey(claim)}${JSON.stringify(claim.values)}`, JSON.stringify(widget));

  const runAction = React.useCallback((action: GuestInlineWidgetAction, event: React.SyntheticEvent<HTMLElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if ('url' in action) {
      openUrl(action.url);
      return;
    }
    if ('block' in action) {
      const block = guestInWindow(claim.rule.guestId)?.blocks?.find((candidate) => candidate.name === action.block.name);
      const anchor = mainRef.current;
      if (!block || !anchor) return;
      useGuestBlockPopoverStore.getState().open({
        guestId: claim.rule.guestId,
        block: { name: block.name, entry: block.entry, ...(block.height !== undefined && { height: block.height }) },
        args: action.block.args ?? {},
        anchor,
        chat: { sessionId: chatSessionId, directory: chatDirectory, columnId },
        ...(link && { link: { url: link, open: () => openUrl(link) } }),
      });
      return;
    }
    void runInlineWidgetServiceAction(claim, action.service.path, action.service.body).then((done) => {
      if (!done) toast.error(t('contextPanel.plugin.inlineWidget.actionFailed'));
      else loadInlineWidgetContent(claim, true);
    });
  }, [chatDirectory, chatSessionId, claim, columnId, link, openUrl, t]);

  const onAction = inert ? null : runAction;
  const lastText = widget.parts.reduce((last, part, index) => ('text' in part ? index : last), -1);
  const drawPart = (part: GuestInlineWidgetPart, index: number) => <WidgetPart key={index} part={part} directory={directory} busy={busy} shrinks={index === lastText} onAction={onAction} />;
  const action = inert ? undefined : widget.action;
  const interactive = !inert && (Boolean(link) || Boolean(action));
  const className = cn(interactive ? INTERACTIVE_REFERENCE_CHIP_CLASS : INLINE_REFERENCE_CHIP_CLASS, widget.tone && BORDER_TONE_CLASS[widget.tone], busy && 'opacity-80');
  const data = { 'data-oc-inline-widget': claim.rule.guestId, 'data-oc-inline-widget-name': claim.rule.name };
  if (!interactive) return <span {...data} className={className} aria-busy={busy || undefined}>{widget.parts.map(drawPart)}</span>;

  const segments = segmentsOf(widget.parts, claim.label);
  const mainIndex = segments.findIndex((segment) => !segment.button);
  const activate = (event: React.MouseEvent<HTMLElement> | React.KeyboardEvent<HTMLElement>) => {
    if (!action) return;
    if ('key' in event && event.key !== 'Enter' && event.key !== ' ') return;
    if (!('key' in event) && !isPlainClick(event)) return;
    runAction(action, event);
  };
  return (
    <span {...data} className={className} aria-busy={busy || undefined}>
      {segments.map(({ button, items }, index) => {
        const parts = items.map((item) => drawPart(item.part, item.index));
        if (button) return parts;
        const isMain = index === mainIndex;
        const segmentKey = isMain ? 'main' : `link-${index}`;
        const main = {
          ref: isMain ? (node: HTMLElement | null) => { mainRef.current = node; } : undefined,
          tabIndex: isMain ? 0 : -1,
          className: cn(
            'oc-inline-widget-main inline-flex h-full items-center gap-1 rounded-[inherit]',
            items.some((item) => item.index === lastText) ? 'min-w-0 overflow-x-clip' : 'shrink-0',
            index === 0 && '-ms-1.5 ps-1.5',
            index === segments.length - 1 && '-me-1.5 pe-1.5',
          ),
        };
        return link ? (
          <a
            key={segmentKey}
            {...main}
            href={link}
            target="_blank"
            rel="noopener noreferrer"
            title={link}
            onClick={(event) => {
              if (action && isPlainClick(event)) runAction(action, event);
              else onOpenLink?.(event);
            }}
            onAuxClick={onAuxLink}
          >
            {parts}
          </a>
        ) : (
          <span key={segmentKey} {...main} role="button" onClick={activate} onKeyDown={activate}>{parts}</span>
        );
      })}
    </span>
  );
}
