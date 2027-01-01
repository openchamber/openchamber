import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { useI18n, type I18nKey } from '@/lib/i18n';
import type { Session } from '@/lib/opencode/model';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionTurnActivity } from '@/sync/global-session-status';
import { SessionMenuItemHint } from '../../SessionMenuItemHint';
import { canStartFromSession, startFromSession, type NewSessionKind, type NewSessionPlace } from './newFromSession';
import type { SessionMenuSlots } from './sessionMenuSlots';

type NewFromSessionItemsProps = {
  session: Session;
  Item: SessionMenuSlots['Item'];
  touch?: boolean;
  iconClassName?: string;
  open?: (created: Session) => void;
};

type NewItem = { kind: NewSessionKind; place: NewSessionPlace; icon: 'lead' | 'chat-new'; label: I18nKey; labelWithoutTabs: I18nKey; hint: I18nKey };

const ITEMS: readonly NewItem[] = [
  {
    kind: 'lead', place: 'beside', icon: 'lead',
    label: 'sessions.sidebar.project.actions.newLead',
    labelWithoutTabs: 'sessions.sidebar.project.actions.newLead',
    hint: 'sessions.sidebar.session.menuHint.newLeadBeside',
  },
  {
    kind: 'lead', place: 'inPlace', icon: 'lead',
    label: 'sessions.sidebar.session.newLead.sameTab',
    labelWithoutTabs: 'sessions.sidebar.session.newLead.replace',
    hint: 'sessions.sidebar.session.menuHint.newLead',
  },
  {
    kind: 'session', place: 'beside', icon: 'chat-new',
    label: 'sessions.sidebar.project.actions.newSession',
    labelWithoutTabs: 'sessions.sidebar.project.actions.newSession',
    hint: 'sessions.sidebar.session.menuHint.newSessionBeside',
  },
  {
    kind: 'session', place: 'inPlace', icon: 'chat-new',
    label: 'sessions.sidebar.session.newSession.sameTab',
    labelWithoutTabs: 'sessions.sidebar.session.newSession.replace',
    hint: 'sessions.sidebar.session.menuHint.newSession',
  },
];

export function NewFromSessionItems({ session, Item, touch = false, iconClassName = 'me-1 h-4 w-4', open }: NewFromSessionItemsProps): React.ReactNode {
  const { t } = useI18n();
  const running = useSessionTurnActivity(session.id) !== null;
  const hasTabs = useUIStore((state) => state.sessionTabsEnabled) && !touch;
  if (!canStartFromSession(session)) return null;
  return ITEMS.map(({ kind, place, icon, label, labelWithoutTabs, hint }) => {
    const id = `${kind}-${place}`;
    const blocked = running && place === 'inPlace';
    const item = (
      <Item
        key={id}
        disabled={blocked}
        onClick={() => { void startFromSession(session.id, { kind, place, open }, t); }}
        className="w-full [&>svg]:me-1"
        data-session-new={id}
      >
        <Icon name={icon} className={iconClassName} />
        <span className="flex min-w-0 max-w-64 flex-col">
          <span>{t(hasTabs ? label : labelWithoutTabs)}</span>
          {touch && blocked ? <span className="typography-micro whitespace-normal">{t('sessions.sidebar.session.newLead.running')}</span> : null}
        </span>
      </Item>
    );
    if (touch) return item;
    return (
      <SessionMenuItemHint key={id} hint={t(blocked ? 'sessions.sidebar.session.newLead.running' : hint)}>
        <span className="block">{item}</span>
      </SessionMenuItemHint>
    );
  });
}
