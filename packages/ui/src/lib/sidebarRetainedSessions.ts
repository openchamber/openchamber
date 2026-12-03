const MAX_RETAINED_SESSIONS = 400;

let retainedIds: readonly string[] | null = null;

const sameIds = (left: readonly string[] | null, right: readonly string[]): boolean => (
  left !== null && left.length === right.length && left.every((id, index) => id === right[index])
);

export const setSidebarRetainedSessionIds = (ids: readonly string[]): boolean => {
  const next = ids.slice(0, MAX_RETAINED_SESSIONS);
  if (sameIds(retainedIds, next)) return false;
  retainedIds = next;
  return true;
};

export const getSidebarRetainedSessionIds = (): readonly string[] | null => retainedIds;

export const clearSidebarRetainedSessionIds = (): void => {
  retainedIds = null;
};
