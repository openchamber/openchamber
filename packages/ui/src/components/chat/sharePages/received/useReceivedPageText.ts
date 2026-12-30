import React from 'react';
import { fetchReceivedPageDocument, type ReceivedPage } from '@/lib/received-pages/api';
import { openedPageAgentText } from './pageText';

export function useReceivedPageText(page: ReceivedPage | null) {
  const [document, setDocument] = React.useState<{ id: string; html: string | null } | null>(null);
  const [attempt, retry] = React.useReducer((value: number) => value + 1, 0);
  const id = page?.opened && !page.source ? page.receivedId : null;
  React.useEffect(() => {
    if (!id) return;
    let live = true;
    setDocument(null);
    void fetchReceivedPageDocument(id).then((html) => {
      if (live) setDocument({ id, html: html.trim() ? html : null });
    }, () => {
      if (live) setDocument({ id, html: null });
    });
    return () => { live = false; };
  }, [id, attempt]);

  const html = document?.id === id ? document.html : undefined;
  const text = React.useMemo(() => page?.opened && (page.source || html)
    ? openedPageAgentText(page, html ?? null) : null, [page, html]);
  return { text, failed: html === null, retry };
}
