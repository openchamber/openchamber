import type { GuestStatusView } from "@openchamber/sdk";
import type { GuestStatusViewFailure } from "@/lib/guests/status-view";
import type { InstalledGuest } from "@/lib/guests/types";

export type WorkStatusExtensionSectionState = {
  id: string;
  title: string;
  width?: number;
  direction?: "rtl";
  touch?: boolean;
  absent?: boolean;
  storedExpanded?: boolean;
  view?: GuestStatusView;
  failure?: GuestStatusViewFailure;
  failAfterAction?: boolean;
  throws?: boolean;
  guestIconSrc?: string;
  props: {
    guest: InstalledGuest;
    directory: string | null;
    sessionId: string | null;
  };
};

const view: GuestStatusView = {
  rows: [{ kind: "line", id: "reading", label: "Time", value: "10:15" }],
  controls: [{ kind: "button", id: "refresh", label: "Refresh" }],
  summary: "UTC 10:15",
};

const source = { path: "/status", interval: 60_000 };
const entry = "status/index.html";
const packageIcon = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg>')}`;

function state(
  variant: string,
  title: string,
  guest: Partial<InstalledGuest> = {},
  options: Omit<WorkStatusExtensionSectionState, "id" | "title" | "props"> & { directory?: string | null } = {},
): WorkStatusExtensionSectionState {
  const id = `ext-section-${variant}`;
  const { directory = "/workspace/openchamber", ...fixture } = options;
  return {
    id,
    title,
    ...fixture,
    props: {
      guest: {
        id,
        name: title,
        icon: "time",
        statusSource: source,
        capabilities: { requested: ["service"], granted: ["service"] },
        ...guest,
      },
      directory,
      sessionId: "ses_status",
    },
  };
}

export const workStatusExtensionSectionColumns = [
  [
    state("folded", "Clock", { statusDefaultExpanded: false, statusRequiresProject: true }, { view }),
    state("inline", "Services", { name: "Monitor", statusTitle: "Services" }, { view }),
    state("below", "Display", {}, {
      view: {
        ...view,
        controls: [
          { kind: "button", id: "reload", label: "Reload" },
          { kind: "button", id: "locked", label: "Locked", disabled: true },
          { kind: "select", id: "mode", label: "Mode", value: "short", options: [
            { value: "short", label: "Short" },
            { value: "full", label: "Full" },
          ] },
        ],
      },
    }),
    state("loading", "Reading"),
    state("invalid", "Invalid source", {}, { failure: "invalid" }),
    state("unreachable", "Offline source", {}, { failure: "unreachable" }),
    state("boundary", "Failed source", {}, { throws: true }),
    state("stale", "Last reading", {}, {
      failAfterAction: true,
      view: { ...view, controls: [{ kind: "button", id: "retry", label: "Check again" }] },
    }),
  ],
  [
    state("frame", "Board", { statusSource: undefined, statusEntry: entry, statusHeight: 140 }),
    state("frame-default", "Default board", { statusSource: undefined, statusEntry: entry }),
    state("frame-min", "Small board", { statusSource: undefined, statusEntry: entry, statusHeight: 1 }),
    state("needs-project", "Project", { statusRequiresProject: true }, { directory: null, absent: true }),
    state("empty-project", "Project", { statusRequiresProject: true }, { directory: "", absent: true }),
    state("stored-open", "Saved open", { statusDefaultExpanded: false }, { storedExpanded: true, view: { rows: [] } }),
    state("stored-folded", "Saved folded", { icon: "icons/status.svg" }, { guestIconSrc: packageIcon, storedExpanded: false, view }),
    state("long", "Background services of the whole workspace and its containers", {}, { width: 200, view: { rows: [] } }),
    state("rtl", "الخدمات", {}, { direction: "rtl", touch: true, view: {
      rows: [{ kind: "line", id: "reading", label: "الوقت", value: "١٠:١٥" }],
      controls: [{ kind: "button", id: "rescan", label: "تحديث" }],
    } }),
  ],
  [
    state("frame-max", "Large board", { statusSource: undefined, statusEntry: entry, statusHeight: 2000 }),
  ],
] satisfies WorkStatusExtensionSectionState[][];

export const workStatusExtensionSectionStates: WorkStatusExtensionSectionState[] = workStatusExtensionSectionColumns.flat();
