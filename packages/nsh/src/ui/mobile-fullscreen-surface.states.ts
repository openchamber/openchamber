const UNIT = "mobile-fullscreen-surface";

type SurfaceState = {
  id: string;
  open: boolean;
  variant?: "dialog";
  dialogAlign?: "app";
  chatInsets?: { left: number; right: number };
  width?: number;
  locale?: "ar";
  headerless?: boolean;
  noHeaderBorder?: boolean;
  disableEscapeDismiss?: boolean;
  longTitle?: boolean;
  nodeHeader?: boolean;
  empty?: boolean;
  childHandlesEscape?: boolean;
  hasField?: boolean;
};

export const mobileFullscreenSurfaceStates: readonly SurfaceState[] = [
  { id: `${UNIT}-fullscreen`, open: true },
  { id: `${UNIT}-closed`, open: false },
  { id: `${UNIT}-dialog`, open: true, variant: "dialog" },
  { id: `${UNIT}-chat`, open: true, variant: "dialog", chatInsets: { left: 740, right: 24 } },
  { id: `${UNIT}-app`, open: true, variant: "dialog", dialogAlign: "app", chatInsets: { left: 740, right: 24 } },
  { id: `${UNIT}-headerless`, open: true, headerless: true },
  { id: `${UNIT}-headerless-empty`, open: true, headerless: true, empty: true },
  { id: `${UNIT}-empty`, open: true, noHeaderBorder: true, empty: true },
  { id: `${UNIT}-header-nodes`, open: true, noHeaderBorder: true, nodeHeader: true },
  { id: `${UNIT}-escape-disabled`, open: true, disableEscapeDismiss: true },
  { id: `${UNIT}-escape-handled`, open: true, childHandlesEscape: true },
  { id: `${UNIT}-field`, open: true, hasField: true },
  { id: `${UNIT}-narrow`, open: true, variant: "dialog", width: 320, longTitle: true },
  { id: `${UNIT}-rtl`, open: true, variant: "dialog", width: 320, longTitle: true, locale: "ar" },
];

export function mobileFullscreenSurfaceState(id: string) {
  return mobileFullscreenSurfaceStates.find((state) => state.id === id) ?? mobileFullscreenSurfaceStates[0];
}

export function mobileFullscreenSurfaceInsets(state: SurfaceState, width: number) {
  if (!state.width) return state.chatInsets;
  const inset = Math.max(16, (width - state.width) / 2);
  return { left: inset, right: inset };
}

export const surfaceCopy = {
  open: "mobile.nav.aria",
  title: "mobile.menu.instances",
  subtitle: "mobile.connect.url.label",
  longTitle: "mobile.connect.welcome.description",
  longSubtitle: "mobile.connect.recovery.description",
  trailing: "mobile.menu.update",
  content: "mobile.sessions.empty.noProjectsDescription",
  action: "mobile.connect.scanQr",
  disabled: "mobile.connect.advanced",
} as const;
