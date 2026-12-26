export const pageStyleTexts = {
  latin: "Save the report",
  arabic: "احفظ التقرير",
  long: "A line that is much longer than the box it stands in and has to be cut somewhere",
  bar: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAEklEQVR4nGNgQID/aBgDDGMFAEGoH+EaY7B4AAAAAElFTkSuQmCC",
  path: "packages/nsh/src/web/page/style.ts",
} as const;

export const pageStyleDirections = ["ltr", "rtl"] as const;

export const PAGE_STYLE_MOTION_MS = 300;

const DOT = "size-3 bg-primary";
export const pageStyleClasses = {
  box: "w-[200px] bg-muted",
  line: "text-[14px] leading-[20px]",
  dot: DOT,
  disabled: "size-6 bg-muted disabled:bg-primary disabled:opacity-50",
  dark: "size-6 bg-muted dark:bg-primary",
  fades: `${DOT} transition-opacity duration-300`,
  stillWhenReduced: "motion-reduce:transition-none",
  faded: "opacity-20",
  shown: "opacity-100",
  chip: "h-[18px] w-10 bg-primary",
  stage: "w-[240px] items-start gap-1",
} as const;
