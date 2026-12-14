import type { TrackerAPI } from "@/lib/api/types";

const pending = <T>(): Promise<T> => new Promise<T>(() => undefined);

export const quietTrackerAPI = (calls: (name: string) => void): TrackerAPI => ({
  providers: () => pending(),
  authStatus: () => pending(),
  authStart: () => {
    calls("authStart");
    return pending();
  },
  authCancel: async () => calls("authCancel"),
  authConnectToken: () => pending(),
  authSaveOAuthClient: () => pending(),
  authDisconnect: () => {
    calls("authDisconnect");
    return pending();
  },
  authActivate: () => {
    calls("authActivate");
    return pending();
  },
  list: () => pending(),
  refreshListReads: () => pending(),
  refreshItemReads: () => pending(),
  get: () => pending(),
  states: () => pending(),
  savedFilters: () => pending(),
  updateState: () => pending(),
  commentCreate: () => pending(),
  mappingGet: () => pending(),
  mappingSet: () => pending(),
  sessionStatusPost: () => pending(),
  preferencesGet: () => pending(),
  preferencesSet: () => pending(),
});
