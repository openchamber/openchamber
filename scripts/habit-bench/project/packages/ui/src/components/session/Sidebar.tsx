import { useState } from 'react';
import { removeDraft } from '../../lib/drafts';
import { translate, type Locale } from '../../lib/i18n';
import type { SessionSummary } from '../../lib/sessionTitle';
import { SessionRow } from './SessionRow';

type SidebarProps = { sessions: SessionSummary[]; activeId: string; locale: Locale; onOpen: (id: string) => void; onClosed: (id: string) => void };

export const Sidebar = ({ sessions, activeId, locale, onOpen, onClosed }: SidebarProps) => {
  const [query, setQuery] = useState('');
  const close = (id: string) => {
    if (!window.confirm(translate(locale, 'session.close.confirm'))) return;
    removeDraft(id);
    onClosed(id);
  };
  const shown = sessions.filter((session) => (session.title ?? '').toLowerCase().includes(query.toLowerCase()));
  return (
    <nav>
      <input value={query} placeholder={translate(locale, 'sidebar.search.placeholder')} onChange={(event) => setQuery(event.target.value)} />
      {shown.map((session) => <SessionRow key={session.id} session={session} locale={locale} active={session.id === activeId} onOpen={onOpen} onClose={close} />)}
    </nav>
  );
};
