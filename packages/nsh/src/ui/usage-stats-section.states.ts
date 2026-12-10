export type SectionState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    title: string;
    caption?: string;
    subtitle?: string;
    children: string;
  };
};

export const usageStatsSectionStates: readonly SectionState[] = [
  { id: "usage-stats-section-base", width: 320, direction: "ltr", props: {"title":"Example title","caption":"Example text for the preview","subtitle":"Example title","children":"Example content"} },
  { id: "usage-stats-section-title-long", width: 320, direction: "ltr", props: {"title":"Example title that runs long enough to wrap or truncate in a narrow frame","caption":"Example text for the preview","subtitle":"Example title","children":"Example content"} },
  { id: "usage-stats-section-caption-long", width: 320, direction: "ltr", props: {"title":"Example title","caption":"Example text for the preview that runs long enough to wrap or truncate in a narrow frame","subtitle":"Example title","children":"Example content"} },
  { id: "usage-stats-section-subtitle-long", width: 320, direction: "ltr", props: {"title":"Example title","caption":"Example text for the preview","subtitle":"Example title that runs long enough to wrap or truncate in a narrow frame","children":"Example content"} },
  { id: "usage-stats-section-children-long", width: 320, direction: "ltr", props: {"title":"Example title","caption":"Example text for the preview","subtitle":"Example title","children":"Example content that runs long enough to wrap or truncate in a narrow frame"} },
  { id: "usage-stats-section-narrow", width: 160, direction: "ltr", props: {"title":"Example title","caption":"Example text for the preview","subtitle":"Example title","children":"Example content"} },
  { id: "usage-stats-section-rtl", width: 320, direction: "rtl", props: {"title":"Example title","caption":"Example text for the preview","subtitle":"Example title","children":"Example content"} },
];
