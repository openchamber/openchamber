export type SessionSummary = { id: string; title?: string; directory: string };

const MAX_LENGTH = 40;

/** The name a session shows in the sidebar. */
export const sessionTitle = (session: SessionSummary): string => {
  const title = session.title?.trim();
  if (!title) return 'New session';
  return title.length > MAX_LENGTH ? `${title.slice(0, MAX_LENGTH)}…` : title;
};
