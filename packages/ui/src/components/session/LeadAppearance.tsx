import React from 'react';
import { Popover } from '@base-ui/react/popover';
import { Icon } from '@/components/icon/Icon';
import { SETTINGS_FIELD_LABEL_CLASS } from '@/components/sections/shared/SettingsSection';
import { toast } from '@/components/ui';
import { Button } from '@/components/ui/button';
import { dropdownMenuPopupClass } from '@/components/ui/dropdown-menu.styles';
import { GlassRedrawGuard } from '@/components/ui/glass-redraw-guard';
import { SettingsColorField } from '@/components/sections/shared/SettingsColorField';
import { MobileOverlayPanel } from '@/components/ui/MobileOverlayPanel';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useDeviceInfo } from '@/lib/device';
import { useI18n, type I18nKey } from '@/lib/i18n';
import { LEAD_BOT_ICONS, LEAD_BOT_KEYS, LEAD_COLOR_KEYS, leadColorValue, shuffledLeadAvatar, type LeadAvatar, type LeadBotKey, type LeadColorKey } from '@/lib/leadAvatar';
import type { Session } from '@/lib/opencode/model';
import { getLeadAvatar, getLeadMarkAt } from '@/lib/sessionLead';
import { cn } from '@/lib/utils';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useShownLeadAvatar } from '@/sync/lead-avatar-picks';
import { pickLeadAvatar } from '@/sync/session-lead';
import { closeLeadAppearance, useLeadAppearanceRequest, type LeadAppearanceRequest } from './leadAppearanceRequest';

const botLabelKey = (key: LeadBotKey): I18nKey => `sessions.leadAppearance.bot.${key}` as const;

const colorLabelKey = (key: LeadColorKey): I18nKey => `sessions.leadAppearance.colorToken.${key}` as const;

const BOT_CELL_CLASS = 'flex h-8 w-8 items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--interactive-focus-ring)]';

function LeadAppearancePicker({ session, at, stored }: { session: Session; at: number; stored: LeadAvatar }): React.ReactNode {
  const { t } = useI18n();
  const avatar = useShownLeadAvatar(session.id, stored);
  const save = (next: LeadAvatar) => {
    if (next.icon === avatar.icon && next.color === avatar.color) return;
    pickLeadAvatar(session.id, { at, avatar: next, directory: session.directory }, () => toast.error(t('sessions.leadAppearance.failed')));
  };
  const presets = LEAD_COLOR_KEYS.map((key) => ({ value: key, paint: leadColorValue(key), title: t(colorLabelKey(key)), label: t(colorLabelKey(key)) }));
  return (
    <div className="space-y-4">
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
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className={SETTINGS_FIELD_LABEL_CLASS}>{t('sessions.leadAppearance.symbol')}</div>
          <Button type="button" size="xs" variant="ghost" onClick={() => save(shuffledLeadAvatar(avatar, Math.random))}>
            <Icon name="shuffle" className="size-3.5" />
            {t('sessions.leadAppearance.shuffle')}
          </Button>
        </div>
        <div className="grid grid-cols-8 gap-1">
          {LEAD_BOT_KEYS.map((key) => {
            const selected = key === avatar.icon;
            const label = t(botLabelKey(key));
            return (
              <Tooltip key={key}>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => save({ icon: key, color: avatar.color })}
                    aria-pressed={selected}
                    aria-label={label}
                    className={cn(BOT_CELL_CLASS, selected ? 'bg-interactive-selection text-interactive-selection-foreground' : 'text-foreground hover:bg-[var(--interactive-hover)]')}
                  >
                    <Icon name={LEAD_BOT_ICONS[key]} className="h-4 w-4" />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="top" sideOffset={6}>{label}</TooltipContent>
              </Tooltip>
            );
          })}
        </div>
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
  const picker = session && avatar && at !== null && at === current?.markAt ? <LeadAppearancePicker session={session} at={at} stored={avatar} /> : null;
  const anchor = request?.anchor ?? null;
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
