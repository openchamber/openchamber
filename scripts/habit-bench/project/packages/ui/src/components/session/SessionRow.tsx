import { translate, type Locale } from '../../lib/i18n';
import { sessionTitle, type SessionSummary } from '../../lib/sessionTitle';

type SessionRowProps = { session: SessionSummary; locale: Locale; active: boolean; onOpen: (id: string) => void; onClose: (id: string) => void };

export const SessionRow = ({ session, locale, active, onOpen, onClose }: SessionRowProps) => (
  <div className={active ? 'session-row session-row-active' : 'session-row'}>
    <button type="button" onClick={() => onOpen(session.id)}>{sessionTitle(session)}</button>
    <button type="button" aria-label={translate(locale, 'session.close.label')} onClick={() => onClose(session.id)}>×</button>
  </div>
);
