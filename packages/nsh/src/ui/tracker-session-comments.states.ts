import type { TrackerAPI, TrackerProviderId } from "@/lib/api/types";

type Read = boolean | "pending" | "error";
type Write = "pending" | "error" | "keep-off";

export type TrackerSessionCommentsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: { providerId: TrackerProviderId; provider: string };
  read: Read;
  write?: Write;
};

const linear = { providerId: "linear", provider: "Linear" };
const external = { providerId: "acme-tickets", provider: "Acme Tickets" };

export const trackerSessionCommentsStates: readonly TrackerSessionCommentsState[] = [
  { id: "tracker-session-comments-off", width: 400, direction: "ltr", props: linear, read: false },
  { id: "tracker-session-comments-on", width: 400, direction: "ltr", props: linear, read: true },
  { id: "tracker-session-comments-loading", width: 400, direction: "ltr", props: linear, read: "pending" },
  {
    id: "tracker-session-comments-error",
    width: 288,
    direction: "ltr",
    props: { ...external, provider: "Bureau de suivi des demandes et interventions techniques" },
    read: "error",
  },
  { id: "tracker-session-comments-narrow", width: 148, direction: "ltr", props: external, read: false },
  { id: "tracker-session-comments-rtl", width: 400, direction: "rtl", props: external, read: true },
  { id: "tracker-session-comments-save-on", width: 400, direction: "ltr", props: linear, read: false, write: "pending" },
  { id: "tracker-session-comments-save-off", width: 400, direction: "ltr", props: linear, read: true, write: "pending" },
  { id: "tracker-session-comments-rollback", width: 400, direction: "ltr", props: linear, read: true, write: "error" },
  { id: "tracker-session-comments-authoritative", width: 400, direction: "ltr", props: linear, read: false, write: "keep-off" },
];

const unexpected = async (): Promise<never> => {
  throw new Error("Unexpected tracker operation in the session comments fixture");
};

export function trackerSessionCommentsFixtureAPI(
  state: TrackerSessionCommentsState,
  record: (event: string) => void = () => {},
): TrackerAPI {
  return {
    providers: unexpected,
    authStatus: unexpected,
    authStart: unexpected,
    authCancel: unexpected,
    authConnectToken: unexpected,
    authSaveOAuthClient: unexpected,
    authDisconnect: unexpected,
    authActivate: unexpected,
    list: unexpected,
    refreshListReads: unexpected,
    refreshItemReads: unexpected,
    get: unexpected,
    states: unexpected,
    savedFilters: unexpected,
    updateState: unexpected,
    commentCreate: unexpected,
    mappingGet: unexpected,
    mappingSet: unexpected,
    sessionStatusPost: unexpected,
    preferencesGet: async (providerId) => {
      record(`get:${providerId}`);
      if (state.read === "error") throw new Error("Preferences unavailable");
      if (state.read === "pending") return new Promise(() => {});
      return { sessionComments: state.read };
    },
    preferencesSet: async (providerId, { sessionComments }) => {
      record(`set:${providerId}:${sessionComments}`);
      if (state.write === "error") throw new Error("Preferences could not be saved");
      if (state.write === "pending") return new Promise(() => {});
      return { sessionComments: state.write === "keep-off" ? false : sessionComments };
    },
  };
}
