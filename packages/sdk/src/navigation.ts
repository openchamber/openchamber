import { OPENCHAMBER_SDK_API_VERSION, OPENCHAMBER_SDK_CHANNEL } from './api-version.ts';
import type { GuestItem, GuestOpenCommitMessage, GuestOpenSurfaceMessage, GuestOpenWalkthroughMessage } from './contract.ts';
import { HostRequestError } from './host-errors.ts';

export const PROJECT_KNOWLEDGE_TABS = ['notes', 'todos', 'plans'] as const;
export type ProjectKnowledgeTab = (typeof PROJECT_KNOWLEDGE_TABS)[number];
export type OpenSurfaceOptions =
  | { tab: ProjectKnowledgeTab; item?: never }
  | { item: GuestItem; tab?: never };

export const OPEN_SESSION_PLACEMENTS = ['main', 'side'] as const;
export type OpenSessionPlacement = (typeof OPEN_SESSION_PLACEMENTS)[number];
export type OpenSessionOptions = { messageId?: string; placement?: OpenSessionPlacement };

export const supportedPlacement = (options: OpenSessionOptions | undefined, hostOpensSide: boolean): OpenSessionPlacement | undefined => {
  const placement = options?.placement;
  if (placement !== undefined && !OPEN_SESSION_PLACEMENTS.includes(placement)) {
    throw new HostRequestError('HOST_REJECTED', 'Placement must be main or side.');
  }
  if (placement === 'side' && !hostOpensSide) {
    throw new HostRequestError('UNSUPPORTED', 'This OpenChamber cannot open a session in the side chat here.');
  }
  return placement;
};

export type OpenCommitRequest = {
  sha: string;
};

export const GUEST_COMMIT_SHA = /^[0-9a-f]{7,64}$/i;

export const isGuestCommitSha = (value: string): boolean => GUEST_COMMIT_SHA.test(value);

export type OpenWalkthroughRequest = {
  base: string;
};

export const GUEST_WALKTHROUGH_BASE_MAX = 255;

export type GuestNavigationClient = {
  openSurface: (surfaceId: string, options?: OpenSurfaceOptions) => Promise<void>;
  openCommit: (sha: string) => Promise<void>;
  openWalkthrough: (request: OpenWalkthroughRequest) => Promise<void>;
};

export const guestNavigationCalls = (
  request: (message: GuestOpenCommitMessage | GuestOpenSurfaceMessage | GuestOpenWalkthroughMessage) => Promise<void>,
  nextId: () => string,
  refuse: (message: string) => Promise<never>,
): GuestNavigationClient => ({
  openSurface: (surfaceId, options) => request({
    channel: OPENCHAMBER_SDK_CHANNEL,
    v: OPENCHAMBER_SDK_API_VERSION,
    type: 'open-surface',
    id: nextId(),
    payload: options === undefined ? { surfaceId } : { surfaceId, options },
  }),
  openCommit: (sha) => (isGuestCommitSha(sha)
    ? request({ channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION, type: 'open-commit', id: nextId(), payload: { sha } })
    : refuse('Commit id must be 7 to 64 hex characters.')),
  openWalkthrough: ({ base }) => {
    const trimmed = base.trim();
    if (!trimmed || trimmed.length > GUEST_WALKTHROUGH_BASE_MAX) return refuse(`Base must contain 1 to ${GUEST_WALKTHROUGH_BASE_MAX} characters.`);
    return request({ channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION, type: 'open-walkthrough', id: nextId(), payload: { base: trimmed } });
  },
});
