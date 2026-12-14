export type UnreadReplyStart<A> = { readonly anchor: A; readonly index: number };

export function unreadReplyStart<A>(unread: A | null | undefined, indexOf: (anchor: A) => number | undefined): UnreadReplyStart<A> | null {
  const index = unread ? indexOf(unread) : undefined;
  return unread && index !== undefined ? { anchor: unread, index } : null;
}
