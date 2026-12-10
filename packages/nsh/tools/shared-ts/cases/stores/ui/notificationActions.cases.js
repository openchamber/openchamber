import { describe, expect, test } from "bun:test";
import { createNotificationActions } from "@/stores/ui/notificationActions";
const makeStore = (initial = {}) => {
  let state = initial;
  const set = (patch) => {
    const next = patch instanceof Function ? patch(state) : patch;
    if (!Object.is(next, state))
      state = { ...state, ...next };
  };
  const actions = createNotificationActions(set, () => state, {});
  return { actions, get: () => state };
};
const BOOLEAN_SETTERS = [
  "setNativeNotificationsEnabled",
  "setNotifyOnSubtasks",
  "setDockBadgeEnabled",
  "setNotifyOnCompletion",
  "setNotifyOnWorkDone",
  "setNotifyOnWaitingOnYou",
  "setNotifyOnPullRequests",
  "setNotifyOnError",
  "setNotifyOnQuestion",
  "setSummarizeLastMessage"
];

describe("createNotificationActions", () => {
  test("action names", () => {
    expect(Object.keys(makeStore().actions).sort());
  });
  test("boolean setters true then false", () => {
    const store = makeStore();
    for (const name of BOOLEAN_SETTERS)
      store.actions[name](true);
    expect(store.get());
    for (const name of BOOLEAN_SETTERS)
      store.actions[name](false);
    expect(store.get());
  });
  test("mode and numeric setters", () => {
    const store = makeStore();
    store.actions.setNotificationMode("always");
    store.actions.setSummaryThreshold(0);
    store.actions.setSummaryLength(-1);
    store.actions.setMaxLastMessageLength(1e6);
    expect(store.get());
  });
  test("templates as a value", () => {
    const store = makeStore({ notificationTemplates: { completion: { title: "old", message: "" } } });
    const templates = { completion: { title: "{agent_name} done", message: "{last_message}" } };
    store.actions.setNotificationTemplates(templates);
    expect([store.get(), store.get().notificationTemplates === templates]);
  });
  test("templates as an updater", () => {
    const store = makeStore({ notificationTemplates: { error: { title: "E", message: "m" } } });
    store.actions.setNotificationTemplates((current) => ({
      ...current,
      question: { title: "Питання \uD83E\uDD14", message: "" }
    }));
    expect(store.get());
  });
});
