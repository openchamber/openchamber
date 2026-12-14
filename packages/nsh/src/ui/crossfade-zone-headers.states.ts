export type CrossfadeZoneHeadersZone = {
  rows: readonly string[];
} & (
  | { header: string; headerKey?: never }
  | { header?: never; headerKey: "sessions.sidebar.activity.pinnedTitle" | "sessions.sidebar.activity.projectsTitle" }
);

export type CrossfadeZoneHeadersState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  scrollOffset: number;
  mode?: "standalone" | "no-scroll-ref";
  interactive?: boolean;
  virtualStarts?: readonly number[];
  leadingSpace?: number;
  props: {
    suspended?: boolean;
    layoutKey?: string;
  };
  zones: readonly CrossfadeZoneHeadersZone[];
};

const zones: readonly CrossfadeZoneHeadersZone[] = [
  { header: "openchamber", rows: ["Fix sidebar scroll", "Port the composer", "Release notes"] },
  { header: "opencode", rows: ["Session sync", "Provider limits", "Plugin hooks"] },
  { header: "website", rows: ["Blog post draft", "Pricing page"] },
];

const longZones: readonly CrossfadeZoneHeadersZone[] = [
  { header: "a-project-with-a-very-long-name-that-runs-past-the-sidebar-width", rows: ["First session", "Second session", "Third session"] },
  { header: "another-project-whose-name-is-long-enough-to-wrap-in-a-narrow-frame", rows: ["Fourth session", "Fifth session"] },
];

const rtlZones: readonly CrossfadeZoneHeadersZone[] = [
  { header: "مشروع الشريط الجانبي", rows: ["إصلاح التمرير", "نقل المحرر", "ملاحظات الإصدار"] },
  { header: "مشروع الموقع", rows: ["مسودة المقال", "صفحة الأسعار"] },
];

const virtualZones: readonly CrossfadeZoneHeadersZone[] = [
  { headerKey: "sessions.sidebar.activity.pinnedTitle", rows: ["Fix sidebar scroll", "Port the composer"] },
  { headerKey: "sessions.sidebar.activity.projectsTitle", rows: ["Session sync", "Provider limits"] },
];

export const ZONE_ROW_HEIGHT = 28;
export const ZONE_TAIL_HEIGHT = 84;

function state(name: string, overrides: Partial<CrossfadeZoneHeadersState> = {}): CrossfadeZoneHeadersState {
  return {
    id: `crossfade-zone-headers-${name}`,
    width: 320,
    height: 108,
    direction: "ltr",
    scrollOffset: 0,
    props: {},
    zones,
    ...overrides,
  };
}

export const crossfadeZoneHeadersColumns = [
  [
    state("virtual", { zones: virtualZones, virtualStarts: [0, 100], interactive: true }),
    state("virtual-handoff", { zones: virtualZones, virtualStarts: [0, 100], scrollOffset: 100 }),
    state("top"),
    state("pinned", { scrollOffset: 40 }),
    state("handoff", { scrollOffset: 130, props: { layoutKey: "projects" } }),
    state("suspended", { scrollOffset: 130, props: { suspended: true } }),
  ],
  [
    state("empty", { zones: [] }),
    state("before-first", { leadingSpace: 24 }),
    state("standalone", { scrollOffset: 40, mode: "standalone" }),
    state("no-scroll-ref", { scrollOffset: 40, mode: "no-scroll-ref" }),
    state("narrow", { width: 160, scrollOffset: 130, zones: longZones }),
    state("rtl", { direction: "rtl", scrollOffset: 130, zones: rtlZones }),
  ],
] as const;

export const crossfadeZoneHeadersStates = crossfadeZoneHeadersColumns.flat();
