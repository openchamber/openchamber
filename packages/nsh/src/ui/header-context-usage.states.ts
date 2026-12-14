export const HEADER_CONTEXT_SESSION = "ses_header_context";
export const HEADER_CONTEXT_DIRECTORY = "/workspace/openchamber";
export const HEADER_CONTEXT_TOKENS = 125_000;
export const HEADER_CONTEXT_LIMIT = 200_000;
export const HEADER_CONTEXT_COST = 4.1593;

export const HEADER_BUTTON_CLASS_REACT =
  "inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-interactive-hover hover:text-foreground";
export const HEADER_BUTTON_CLASS_NSH =
  "h-7 w-7 flex-row items-center justify-center rounded-md text-muted-foreground hover:bg-interactive-hover hover:text-foreground";

export type HeaderContextUsageState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
};

export const headerContextUsageStates: readonly HeaderContextUsageState[] = [
  { id: "header-context-base", width: 240, direction: "ltr" },
  { id: "header-context-narrow", width: 80, direction: "ltr" },
  { id: "header-context-rtl", width: 240, direction: "rtl" },
];
