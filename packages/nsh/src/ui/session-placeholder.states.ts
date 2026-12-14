import type { SpaceEntry } from "@/lib/spaces/spaces-api";

import type { SessionPlaceholderInput } from "./session-placeholder";

type PlaceholderValues = Omit<SessionPlaceholderInput, "retrySessionLoad" | "t" | "testID" | "markReauthenticating" | "draft" | "space">;

export const placeholderInput: PlaceholderValues = {
  draftOpen: false,
  draftPresentationExiting: false,
  useCompactDraftLayout: false,
  isDesktopExpandedInput: false,
  isSessionHydrating: true,
  messageCount: 0,
  showsCachedRows: false,
  sessionIsWorking: false,
  spaceStopped: false,
  effectiveSessionDirectory: "/repo",
  loadStatus: "loading",
  authSessionExpired: false,
};

export type SessionPlaceholderState = {
  id: string;
  branch: "hydration" | "error" | "draft" | "empty" | "space" | "none";
  values: Partial<PlaceholderValues>;
  width?: number;
  rtl?: boolean;
};

export const stoppedSpace = {
  id: "a1b2c3d4e5f6",
  name: "fixture-space",
  taskTitle: null,
  placeId: "docker-local",
  machine: null,
  projectDirectory: "/repo",
  directory: "/spaces/a1b2c3d4e5f6",
  projectFolder: { path: "/repo", found: true },
  state: "exited",
  stoppedIdle: false,
  step: null,
  failure: null,
  network: { mode: "allowlist", domains: [] },
  grants: [],
  access: "granted",
  needsAccess: [],
  accessFailures: [],
  damage: null,
  setup: null,
} satisfies SpaceEntry;

export const sessionPlaceholderStates: readonly SessionPlaceholderState[] = [
  { id: "hydrating-idle", branch: "hydration", values: {} },
  { id: "hydrating-busy", branch: "hydration", values: { sessionIsWorking: true } },
  { id: "hydrating-expanded", branch: "hydration", values: { isDesktopExpandedInput: true } },
  { id: "error-busy", branch: "error", values: { loadStatus: "error", sessionIsWorking: true } },
  { id: "error-idle-with-partial-rows", branch: "error", values: { loadStatus: "error", messageCount: 2 } },
  { id: "error-auth", branch: "error", values: { loadStatus: "error", authSessionExpired: true }, width: 250, rtl: true },
  { id: "error-live-rows", branch: "none", values: { loadStatus: "error", messageCount: 2, sessionIsWorking: true } },
  { id: "error-cached-rows", branch: "none", values: { loadStatus: "error", messageCount: 2, showsCachedRows: true } },
  { id: "busy-with-messages", branch: "none", values: { messageCount: 4, sessionIsWorking: true } },
  { id: "busy-empty-loaded", branch: "none", values: { isSessionHydrating: false, sessionIsWorking: true } },
  { id: "empty-loaded", branch: "empty", values: { isSessionHydrating: false } },
  { id: "empty-expanded", branch: "empty", values: { isSessionHydrating: false, isDesktopExpandedInput: true } },
  { id: "draft-compact", branch: "draft", values: { draftOpen: true, useCompactDraftLayout: true } },
  { id: "draft-exiting", branch: "draft", values: { draftPresentationExiting: true, useCompactDraftLayout: true } },
  { id: "draft-normal", branch: "none", values: { draftOpen: true } },
  { id: "draft-expanded", branch: "none", values: { draftOpen: true, useCompactDraftLayout: true, isDesktopExpandedInput: true } },
  { id: "stopped-space", branch: "space", values: { loadStatus: "error", spaceStopped: true, effectiveSessionDirectory: stoppedSpace.directory } },
  { id: "stopped-space-no-directory", branch: "hydration", values: { spaceStopped: true, effectiveSessionDirectory: undefined } },
];
