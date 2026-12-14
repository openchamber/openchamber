import type { HostValue } from "nsh";
import type { ProviderWithModelList } from "@/stores/config/types";

import type { GuestHostsProps } from "./guest-hosts";

type State = {
  width: number;
  direction: "ltr" | "rtl";
  props: GuestHostsProps;
};

const guestId = "fixture-extension";

const action = (id: string): NonNullable<GuestHostsProps["actionRequests"]>[number] => ({
  id,
  guestId,
  item: {
    kind: "message", action: "count", sessionId: "target", sessionTitle: "Target", directory: "/target",
    messageId: id, role: "assistant", text: "Fixture message",
  },
  isActive: () => true,
  takeMessage: () => null,
  complete: () => {},
});

const first = action("first");
const second = action("second");
const dialogRequest = {
  guestId: "fixture-extension-with-a-long-name-for-the-attachment-dialog",
  item: first.item,
};
const modelPickRequest = {
  guestId,
  directory: "/fixture/models",
  current: null,
  settle: () => {},
};

export const guestHostProviders: ProviderWithModelList[] = [{
  id: "fixture",
  name: "Fixture provider",
  activation: "enabled",
  package: "fixture",
  models: [{
    id: "preview", modelID: "preview", providerID: "fixture", name: "Preview model",
    capabilities: { tools: true, input: ["text"], output: ["text"] }, variants: [], time: { released: 0 },
    cost: [{ input: 0, output: 0, cache: { read: 0, write: 0 } }], status: "active", enabled: true, limit: { context: 0, output: 0 },
  }],
}];

export const guestHostsStates = {
  "guest-hosts-base": { width: 320, direction: "ltr", props: { scopePaths: ["/fixture"] } },
  "guest-hosts-actions": { width: 320, direction: "ltr", props: { actionRequests: [first, second] } },
  "guest-hosts-actions-and-command": {
    width: 320, direction: "ltr", props: { actionRequests: [second], resolveGuestId: guestId },
  },
  "guest-hosts-command": { width: 320, direction: "ltr", props: { resolveGuestId: guestId } },
  "guest-hosts-narrow": { width: 160, direction: "ltr", props: { dialogRequest } },
  "guest-hosts-picker-loading": { width: 320, direction: "ltr", props: { modelPickRequest } },
  "guest-hosts-picker-ready": {
    width: 320,
    direction: "ltr",
    props: { modelPickRequest: { ...modelPickRequest, directory: null }, modelPicker: { readiness: { isReady: true, isUnavailable: false } } },
  },
  "guest-hosts-rtl": { width: 320, direction: "rtl", props: { modelPickRequest, modelPickLoadFailed: true } },
} satisfies Record<string, State>;

export type GuestHostsStateID = keyof typeof guestHostsStates;

export const guestHostsControls = [
  { id: "guest-hosts-run", label: "workflows.panel.saved.confirmAction", next: "guest-hosts-actions" },
  { id: "guest-hosts-resolve", label: "commandPalette.group.commands", next: "guest-hosts-actions-and-command" },
  { id: "guest-hosts-stop", label: "chat.backgroundShells.stop", next: "guest-hosts-command" },
  { id: "guest-hosts-reset", label: "gitView.common.reset", next: "guest-hosts-base" },
  { id: "guest-hosts-attach", label: "contextPanel.preview.console.attach", next: "guest-hosts-narrow" },
  { id: "guest-hosts-pick", label: "settings.agents.modelSelector.title", next: "guest-hosts-picker-loading" },
  { id: "guest-hosts-pick-ready", label: "settings.agents.modelSelector.section.recent", next: "guest-hosts-picker-ready" },
  { id: "guest-hosts-pick-rtl", label: "common.unavailable", next: "guest-hosts-rtl" },
] as const;

export const guestHostsVariants = guestHostsControls.map(({ next }) => next).filter((id) => id !== "guest-hosts-base");

export function guestHostsStateID(value: HostValue | undefined): GuestHostsStateID {
  return guestHostsControls.find((control) => control.next === value)?.next ?? "guest-hosts-base";
}
