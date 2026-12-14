import type { GuestIconMaskProps, GuestIconProps } from "./guest-rail-icon";

export const fixtureSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path fill="#346" d="M2 4h15v4H6v12H2z"/><circle fill="#c63" fill-opacity=".65" cx="17" cy="15" r="5"/></svg>';
const inlineSrc = `data:image/svg+xml,${encodeURIComponent(fixtureSvg)}`;
const tallSrc = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="12" height="24" viewBox="0 0 12 24"><path d="M0 0h12L7 24H5z"/></svg>')}`;

export const fixtureIconPaths = {
  ready: "/api/guests/rail-fixture/ready.svg",
  failed: "/api/guests/rail-fixture/failed.svg",
  pending: "/api/guests/rail-fixture/pending.svg",
} as const;

type State = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  masked: boolean;
  label?: string;
} & ({ component: "mask"; props: GuestIconMaskProps } | { component: "guest"; props: GuestIconProps });

export const guestRailIconStates: readonly State[] = [
  {
    id: "guest-rail-icon-built-in", width: 320, direction: "ltr", component: "guest", masked: false,
    props: { icon: "window", className: "size-4" },
  },
  {
    id: "guest-rail-icon-sprite-only", width: 320, direction: "ltr", component: "guest", masked: false,
    props: { icon: "archive-stack", className: "size-4" },
  },
  {
    id: "guest-rail-icon-inline", width: 320, direction: "ltr", component: "guest", masked: true,
    props: { icon: "window", iconSrc: inlineSrc, className: "size-[1.0625rem]" },
  },
  {
    id: "guest-rail-icon-package-ready", width: 320, direction: "ltr", component: "guest", masked: true,
    props: { icon: "window", iconSrc: fixtureIconPaths.ready, resolvedSrc: inlineSrc, className: "size-5 text-muted-foreground" },
  },
  {
    id: "guest-rail-icon-package-fallback", width: 320, direction: "ltr", component: "guest", masked: false,
    props: { icon: "window", iconSrc: fixtureIconPaths.failed, className: "size-5 text-muted-foreground" },
  },
  {
    id: "guest-rail-icon-package-pending", width: 320, direction: "ltr", component: "guest", masked: false,
    props: { icon: "window", iconSrc: fixtureIconPaths.pending, className: "size-5 text-muted-foreground" },
  },
  {
    id: "guest-rail-icon-unsupported-source", width: 320, direction: "ltr", component: "guest", masked: false,
    props: { icon: "window", iconSrc: "/fixture/icon.png", className: "size-5 text-muted-foreground" },
  },
  {
    id: "guest-rail-icon-mask-empty", width: 320, direction: "ltr", component: "mask", masked: false,
    props: { src: undefined, className: "size-3.5" },
  },
  {
    id: "guest-rail-icon-narrow", width: 44, direction: "ltr", component: "mask", masked: true,
    props: { src: inlineSrc, className: "ms-1 size-4 text-muted-foreground" },
  },
  {
    id: "guest-rail-icon-tall-art", width: 320, direction: "ltr", component: "mask", masked: true,
    props: { src: tallSrc, className: "size-5" },
  },
  {
    id: "guest-rail-icon-rtl", width: 460, direction: "rtl", component: "guest", masked: false,
    label: "لوحة مراجعة المشروعات المشتركة مع فريق التطوير",
    props: { icon: "arrow-left-s", className: "ms-1 size-4" },
  },
];
