import "../../src/host/install";
import { expect, test } from "nsh/test";

import { useConfigStore } from "@/stores/useConfigStore";
import { useSelectionStore } from "@/sync/selection-store";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { reopenDraft } from "../../src/app/composer/reopen-draft";
import { keepSelectionOfNewSession } from "../../src/app/composer/send-parts";
import { draftHoldsTarget } from "../../src/app/draft/draft-target";

test("a Chat draft whose session was refused comes back as Chat and is not moved to the project", () => {
  const draft = { ...useSessionUIStore.getState().newSessionDraft, draftId: 41, open: true, target: "chat" as const, directoryOverride: null };
  expect(draftHoldsTarget(draft, null)).toBe(false);
  useSessionUIStore.setState({ currentSessionId: "ses_refused", newSessionDraft: { ...draft, open: false } });

  reopenDraft(draft, "ses_refused", "/chats/new-folder");

  const reopened = useSessionUIStore.getState().newSessionDraft;
  expect(useSessionUIStore.getState().currentSessionId).toBeNull();
  expect(reopened).toMatchObject({ draftId: 41, open: true, target: "chat", directoryOverride: null });
  expect(draftHoldsTarget(reopened, null)).toBe(true);
  expect(draftHoldsTarget({ ...reopened, draftId: 42 }, null)).toBe(false);
});

test("a new session keeps the model and agent its first message goes out with", () => {
  useConfigStore.setState({ selectionSource: "manual", currentAgentName: "build", currentProviderId: "other", currentModelId: "default" });

  keepSelectionOfNewSession("ses_new", { agent: "build", model: "acme/large/v2", variant: "high" });

  const selections = useSelectionStore.getState();
  expect(selections.getSessionModelSelection("ses_new")).toEqual({ providerId: "acme", modelId: "large/v2" });
  expect(selections.getSessionAgentSelection("ses_new")).toBe("build");
  expect(selections.getAgentModelForSession("ses_new", "build")).toEqual({ providerId: "acme", modelId: "large/v2" });
  expect(selections.getAgentModelVariantForSession("ses_new", "build", "acme", "large/v2")).toBe("high");
});
