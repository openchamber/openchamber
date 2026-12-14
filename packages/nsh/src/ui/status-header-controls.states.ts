import type { GuestStatusControl } from "@openchamber/sdk";

const refresh: GuestStatusControl = { kind: "button", id: "refresh", label: "Refresh all remote branches" };
const scope: Extract<GuestStatusControl, { kind: "select" }> = {
  kind: "select",
  id: "scope",
  label: "Repository scope",
  value: "current",
  options: [
    { value: "current", label: "Current repository" },
    { value: "all", label: "All repositories" },
  ],
};

const inline = [refresh, scope];
const below: GuestStatusControl[] = [
  refresh,
  { ...scope, value: "archived" },
  { kind: "button", id: "publish", label: "Publish branches", disabled: true },
  { ...scope, id: "locked-scope", label: "Locked scope", disabled: true },
];

export const statusHeaderControlsStates = [
  { id: "desktop-inline", layout: "inline", touch: false, controls: inline },
  { id: "desktop-below", layout: "below", touch: false, controls: below },
  { id: "touch-inline", layout: "inline", touch: true, controls: inline },
  { id: "touch-below", layout: "below", touch: true, controls: below },
] as const;
