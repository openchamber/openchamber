import { HostRequestError } from '@openchamber/sdk';

export type GuestStatusSummaryHandler = (summary: string | undefined) => void;

type StatusSummaryHost = {
  isActive: () => boolean;
  getOwner: () => GuestStatusSummaryHandler | undefined;
  getScope: () => number;
  now?: () => number;
};

const PUBLICATIONS_PER_SECOND = 20;

export const createGuestStatusSummary = ({
  isActive,
  getOwner,
  getScope,
  now = () => performance.now(),
}: StatusSummaryHost) => {
  let disposed = false;
  let published = false;
  let lastSummary: string | undefined;
  let lastOwner: GuestStatusSummaryHandler | undefined;
  let lastScope: number | undefined;
  let windowStart = now();
  let publications = 0;

  return {
    set(summary: string | null, scope: number): void {
      if (disposed || !isActive()) throw new HostRequestError('DISABLED', 'This status frame is no longer active.');
      const owner = getOwner();
      if (!owner) throw new HostRequestError('UNSUPPORTED', 'This frame has no status header.');
      if (scope !== getScope()) throw new HostRequestError('HOST_REJECTED', 'This status summary is for an earlier session or project.');
      const next = summary ?? undefined;
      if (published && lastOwner === owner && lastScope === scope && lastSummary === next) return;
      const time = now();
      if (time - windowStart >= 1000) {
        windowStart = time;
        publications = 0;
      }
      if (publications >= PUBLICATIONS_PER_SECOND) {
        throw new HostRequestError('HOST_REJECTED', 'Status summary changed too often.');
      }
      publications += 1;
      published = true;
      lastOwner = owner;
      lastScope = scope;
      lastSummary = next;
      owner(next);
    },
    reset(): void {
      published = false;
      lastOwner = undefined;
      lastScope = undefined;
      lastSummary = undefined;
    },
    dispose(): void {
      disposed = true;
    },
  };
};
