export function createLiveDrafts() {
  const drafts = new Map<string, string>();
  const errors = new Map<string, string>();
  return {
    draft(session: string): string {
      return drafts.get(session) ?? "";
    },
    edit(session: string, text: string): void {
      drafts.set(session, text);
      errors.delete(session);
    },
    move(from: string, to: string): void {
      if (from === to) return;
      if (!drafts.has(to)) drafts.set(to, drafts.get(from) ?? "");
      drafts.delete(from);
    },
    sent(session: string): void {
      drafts.delete(session);
      errors.delete(session);
    },
    failed(session: string, text: string, error: string): string {
      if ((drafts.get(session) ?? "").length === 0) drafts.set(session, text);
      errors.set(session, error);
      return drafts.get(session) ?? "";
    },
    error(session: string): string | null {
      return errors.get(session) ?? null;
    },
  };
}
