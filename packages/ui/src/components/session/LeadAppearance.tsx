import React from 'react';
import { Popover } from '@base-ui/react/popover';
import { parseGuestIconRef } from '@openchamber/sdk';
import { Icon } from '@/components/icon/Icon';
import { SETTINGS_FIELD_LABEL_CLASS } from '@/components/sections/shared/SettingsSection';
import { toast } from '@/components/ui';
import { Button } from '@/components/ui/button';
import { dropdownMenuPopupClass } from '@/components/ui/dropdown-menu.styles';
import { GlassRedrawGuard } from '@/components/ui/glass-redraw-guard';
import { SettingsColorField } from '@/components/sections/shared/SettingsColorField';
import { MobileOverlayPanel } from '@/components/ui/MobileOverlayPanel';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useIntersectionRows } from '@/hooks/useIntersectionRows';
import { useDeviceInfo } from '@/lib/device';
import { useLeadIconPacks } from '@/lib/guests/lead-icon-packs';
import { useI18n, type I18nKey } from '@/lib/i18n';
import { derivedLeadAvatar, isLeadBotKey, LEAD_COLOR_KEYS, leadColorValue, shuffledLeadAvatar, type LeadAvatar, type LeadColorKey } from '@/lib/leadAvatar';
import { builtInLeadIconPack, findLeadIcon, type LeadIconPack } from '@/lib/leadIconPack';
import type { Session } from '@/lib/opencode/model';
import { getLeadAvatar, getLeadMarkAt } from '@/lib/sessionLead';
import { useHeightMorph } from '@/lib/motion/useSizeMorph';
import { cn } from '@/lib/utils';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useShownLeadAvatar } from '@/sync/lead-avatar-picks';
import { pickLeadAvatar } from '@/sync/session-lead';
import { LeadImageGlyph } from './LeadAvatarIcon';
import { closeLeadAppearance, useLeadAppearanceRequest, type LeadAppearanceRequest } from './leadAppearanceRequest';

const colorLabelKey = (key: LeadColorKey): I18nKey => `sessions.leadAppearance.colorToken.${key}` as const;

const BOT_CELL_CLASS = 'flex h-8 w-8 items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--interactive-focus-ring)]';

const UNSCROLLED_SYMBOLS = 40;

const iconLabelKey = (key: string): I18nKey | null => (isLeadBotKey(key) ? `sessions.leadAppearance.bot.${key}` as const : null);

type ObserveCell = ReturnType<typeof useIntersectionRows>;

function LeadPickerImage({ observe, ...glyph }: { observe: ObserveCell } & Pick<React.ComponentProps<typeof LeadImageGlyph>, 'asset' | 'tint' | 'color'>): React.ReactNode {
  const [visible, setVisible] = React.useState(false);
  const marker = React.useCallback((node: HTMLSpanElement | null) => (node ? observe(node, setVisible) : undefined), [observe]);
  return <span ref={marker} className="flex size-[80%]">{visible ? <LeadImageGlyph {...glyph} className="size-full" /> : null}</span>;
}

function LeadSymbolGrid({ avatar, pack, onPick }: { avatar: LeadAvatar; pack: LeadIconPack; onPick: (icon: string) => void }): React.ReactNode {
  const { t } = useI18n();
  const gridRef = React.useRef<HTMLDivElement>(null);
  const scrollable = pack.icons.size > UNSCROLLED_SYMBOLS;
  const observe = useIntersectionRows(gridRef, pack !== builtInLeadIconPack, 32);
  const color = pack.tint && avatar.color ? leadColorValue(avatar.color) : undefined;
  const openAtSelected = React.useCallback((grid: HTMLDivElement | null) => {
    gridRef.current = grid;
    const selected = grid?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (grid && selected) grid.scrollTop = selected.offsetTop - (grid.clientHeight - selected.offsetHeight) / 2;
  }, []);
  return (
    <div ref={openAtSelected} className={cn('grid grid-cols-8 gap-1', scrollable && 'relative max-h-48 overflow-y-auto [scrollbar-gutter:stable]')}>
      {[...pack.icons].map(([key, asset]) => {
        const selected = key === avatar.icon;
        const labelKey = iconLabelKey(key);
        const label = labelKey ? t(labelKey) : parseGuestIconRef(key)?.iconId ?? key;
        return (
          <Tooltip key={key}>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => onPick(key)}
                aria-pressed={selected}
                aria-label={label}
                className={cn(BOT_CELL_CLASS, selected ? 'bg-interactive-selection text-interactive-selection-foreground' : 'text-foreground hover:bg-[var(--interactive-hover)]')}
              >
                {asset.kind === 'sprite'
                  ? <Icon name={asset.name} className="h-4 w-4" />
                  : <LeadPickerImage asset={asset} tint={pack.tint} color={color} observe={observe} />}
              </button>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={6}>{label}</TooltipContent>
          </Tooltip>
        );
      })}
    </div>
  );
}

function LeadAppearancePicker({ session, at, stored }: { session: Session; at: number; stored: LeadAvatar }): React.ReactNode {
  const { t } = useI18n();
  const picked = useShownLeadAvatar(session.id, stored, at, session.directory);
  const { packs } = useLeadIconPacks(session.directory);
  const [browsedPackId, setBrowsedPackId] = React.useState<string | null>(null);
  const worn = findLeadIcon(packs, picked.icon);
  const pack = packs.find(({ id }) => id === browsedPackId) ?? worn?.pack ?? builtInLeadIconPack;
  const avatar = worn ? picked : { ...picked, icon: derivedLeadAvatar(at).icon };
  const save = (next: LeadAvatar) => {
    if (next.icon === picked.icon && next.color === picked.color) return;
    pickLeadAvatar(session.id, { at, avatar: next, directory: session.directory }, () => toast.error(t('sessions.leadAppearance.failed')));
  };
  const presets = LEAD_COLOR_KEYS.map((key) => ({ value: key, paint: leadColorValue(key), title: t(colorLabelKey(key)), label: t(colorLabelKey(key)) }));
  return (
    <div className="space-y-4">
      {packs.length > 1 ? (
        <div className="space-y-2">
          <div className={SETTINGS_FIELD_LABEL_CLASS}>{t('sessions.leadAppearance.pack')}</div>
          <Select value={pack.id} onValueChange={setBrowsedPackId}>
            <SelectTrigger aria-label={t('sessions.leadAppearance.pack')} className="max-w-full">
              <SelectValue><bdi className="truncate">{pack.name}</bdi></SelectValue>
            </SelectTrigger>
            <SelectContent>
              {packs.map(({ id, name }) => <SelectItem key={id} value={id}><bdi>{name}</bdi></SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      ) : null}
      {worn && pack.tint ? (
        <div className="space-y-2">
          <div className={SETTINGS_FIELD_LABEL_CLASS}>{t('sessions.leadAppearance.color')}</div>
          <SettingsColorField
            value={avatar.color ?? ''}
            onChange={(color) => save({ icon: avatar.icon, color: color || null })}
            presets={presets}
            hexAlways
            labels={{
              empty: t('sessions.leadAppearance.colorNone'),
              swatch: (color) => color,
              custom: t('sessions.leadAppearance.colorCustomAria'),
              hex: t('sessions.leadAppearance.colorHexAria'),
            }}
          />
        </div>
      ) : null}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className={SETTINGS_FIELD_LABEL_CLASS}>{t('sessions.leadAppearance.symbol')}</div>
          <Button type="button" size="xs" variant="ghost" onClick={() => save(shuffledLeadAvatar(avatar, Math.random, [...pack.icons.keys()], pack.tint))}>
            <Icon name="shuffle" className="size-3.5" />
            {t('sessions.leadAppearance.shuffle')}
          </Button>
        </div>
        <LeadSymbolGrid key={pack.id} avatar={avatar} pack={pack} onPick={(icon) => save({ icon, color: avatar.color })} />
      </div>
    </div>
  );
}

type FocusHandoff = { request: LeadAppearanceRequest | null; interacted: boolean; handedOff: boolean; returnTo: HTMLElement | null };

const outsideMenus = (target: EventTarget | null): HTMLElement | null => (
  target instanceof HTMLElement && !target.closest('[role="menu"]') ? target : null
);

export function LeadAppearanceHost(): React.ReactNode {
  const { t } = useI18n();
  const { isMobile } = useDeviceInfo();
  const request = useLeadAppearanceRequest((state) => state.request);
  const current = request?.isCurrent() ? request : null;
  const held = useGlobalSessionsStore((state) => (request ? state.entityById.get(request.session.id) : undefined));
  const session = current ? held ?? current.session : null;
  const avatar = getLeadAvatar(session);
  const at = getLeadMarkAt(session);
  const picker = session && avatar && at !== null && at === current?.markAt ? <LeadAppearancePicker key={session.id} session={session} at={at} stored={avatar} /> : null;
  const anchor = request?.anchor ?? null;
  const popupRef = React.useRef<HTMLDivElement>(null);
  useHeightMorph(popupRef);
  const focus = React.useRef<FocusHandoff>({ request: null, interacted: false, handedOff: false, returnTo: null });
  const focusFor = (): FocusHandoff => {
    if (focus.current.request !== request) focus.current = { request, interacted: false, handedOff: false, returnTo: null };
    return focus.current;
  };

  if (isMobile || !anchor) {
    return (
      <MobileOverlayPanel open={picker !== null} title={t('sessions.leadAppearance.title')} onClose={closeLeadAppearance}>
        <div className="p-4">{picker}</div>
      </MobileOverlayPanel>
    );
  }

  return (
    <Popover.Root
      open={picker !== null}
      onOpenChange={(open, details) => {
        if (open) return;
        const handoff = focusFor();
        if (details.reason === 'focus-out' && !handoff.interacted && !handoff.handedOff) {
          handoff.handedOff = true;
          handoff.returnTo = outsideMenus(details.event instanceof FocusEvent ? details.event.relatedTarget : null) ?? handoff.returnTo;
          details.cancel();
          return;
        }
        closeLeadAppearance();
      }}
    >
      <Popover.Portal>
        <Popover.Positioner anchor={anchor.at} side={anchor.side} align="start" sideOffset={6} collisionPadding={8} className="z-[120]">
          <Popover.Popup
            ref={popupRef}
            aria-label={t('sessions.leadAppearance.title')}
            className={cn(dropdownMenuPopupClass, 'w-[22.5rem] max-w-[calc(100vw-2rem)] p-3')}
            finalFocus={() => focusFor().returnTo ?? true}
            onFocusCapture={(event) => {
              const handoff = focusFor();
              handoff.returnTo = handoff.returnTo ?? outsideMenus(event.relatedTarget);
            }}
            onPointerDownCapture={() => { focusFor().interacted = true; }}
            onKeyDownCapture={() => { focusFor().interacted = true; }}
          >
            {picker}
            <GlassRedrawGuard />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
