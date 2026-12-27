import { useEffect, useState } from 'react';
import { Answer } from './components/session/Answer';
import { Sidebar } from './components/session/Sidebar';
import { readDraft, saveDraft } from './lib/drafts';
import type { Locale } from './lib/i18n';
import type { SessionSummary } from './lib/sessionTitle';

type OpenSession = SessionSummary & { answer: string; milliseconds: number };

export const App = ({ locale }: { locale: Locale }) => {
  const [sessions, setSessions] = useState<OpenSession[]>([]);
  const [activeId, setActiveId] = useState('');
  useEffect(() => { void fetch('/api/sessions').then((response) => response.json()).then(setSessions); }, []);
  const active = sessions.find((session) => session.id === activeId);
  return (
    <main>
      <Sidebar sessions={sessions} activeId={activeId} locale={locale} onOpen={setActiveId} onClosed={(id) => setSessions((all) => all.filter((session) => session.id !== id))} />
      {active && <Answer text={active.answer} milliseconds={active.milliseconds} locale={locale} />}
      {active && <textarea key={active.id} defaultValue={readDraft(active.id)} onChange={(event) => saveDraft(active.id, event.target.value)} />}
    </main>
  );
};
