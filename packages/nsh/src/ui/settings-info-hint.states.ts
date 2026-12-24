export const settingsInfoHintCases = [
  {
    id: "settings-info-hint-default",
    labelKey: "settings.providers.page.auth.apiKeyLabel",
    contentKey: "settings.providers.page.auth.apiKeyTooltip",
  },
  {
    id: "settings-info-hint-multiline",
    labelKey: "settings.providers.page.custom.discovery.fetch",
    contentKey: "settings.providers.page.custom.discovery.info",
    triggerClass: "h-6 w-6",
    contentClass: "max-w-xs",
  },
  {
    id: "settings-info-hint-optional",
    labelKey: "settings.remoteInstances.direct.headers.title",
    contentKey: "settings.remoteInstances.direct.headers.description",
    optional: true,
  },
] as const satisfies readonly {
  id: `settings-info-hint-${string}`;
  labelKey: string;
  contentKey: string;
  triggerClass?: string;
  contentClass?: string;
  optional?: boolean;
}[];

export const settingsInfoHintControls = {
  outside: "settings-info-hint-outside",
  toggle: "settings-info-hint-toggle",
} as const;

export const settingsInfoHintSchemes = ["light", "dark"] as const;

type Action =
  | readonly ["hover" | "click" | "tap" | "tab", string]
  | readonly ["key", "Enter" | "Escape"];

function selector(id: string) {
  return `#fixture [data-testid="${id}"]`;
}

const [defaultHint, multilineHint, optionalHint] = settingsInfoHintCases;
const defaultTrigger = selector(`${defaultHint.id}-trigger`);
const multilineTrigger = selector(`${multilineHint.id}-trigger`);
const optionalTrigger = selector(`${optionalHint.id}-trigger`);
const outside = selector(settingsInfoHintControls.outside);
const toggle = selector(settingsInfoHintControls.toggle);

export const settingsInfoHintFrames = [
  { id: "rest", actions: [], expected: "All 3 triggers have aria-expanded=false and the decorative SVG. No popup is visible." },
  { id: "hover", actions: [["hover", defaultTrigger]], expected: "Default has aria-expanded=true and shows its full help text." },
  { id: "pointer-leave", actions: [["hover", defaultTrigger], ["hover", outside]], expected: "Default has aria-expanded=false; its popup disappears." },
  { id: "focus", actions: [["tab", defaultTrigger]], expected: "Default has keyboard focus and aria-expanded=true; its full help text is visible." },
  { id: "blur", actions: [["tab", defaultTrigger], ["tab", outside]], expected: "Outside has focus; default has aria-expanded=false and its popup disappears." },
  { id: "escape", actions: [["tab", defaultTrigger], ["key", "Escape"]], expected: "Default keeps focus, sets aria-expanded=false and hides its popup." },
  { id: "keyboard-activation", actions: [["tab", defaultTrigger], ["key", "Escape"], ["key", "Enter"]], expected: "Default keeps focus and sets aria-expanded=true. Its popup is visible again." },
  { id: "same-trigger", actions: [["hover", defaultTrigger], ["click", defaultTrigger]], expected: "Default has aria-expanded=false while the pointer is still over it." },
  { id: "reopen", actions: [["hover", defaultTrigger], ["click", defaultTrigger], ["click", defaultTrigger]], expected: "Default has aria-expanded=true again and its popup is visible." },
  { id: "outside-press", actions: [["tab", defaultTrigger], ["click", outside]], expected: "Default has aria-expanded=false and its popup disappears." },
  { id: "touch", actions: [["tap", defaultTrigger]], expected: "Without pointer hover, the tap sets aria-expanded=true and shows the full help text." },
  { id: "touch-dismiss", actions: [["tap", defaultTrigger], ["tap", outside]], expected: "The outside tap sets aria-expanded=false and hides the popup." },
  { id: "multiline", actions: [["hover", multilineTrigger]], expected: "The 24 px trigger opens the narrower popup; the full text wraps across lines without clipping." },
  { id: "optional-shown", actions: [["hover", optionalTrigger]], expected: "Optional has aria-expanded=true and shows its own help; the other 2 stay collapsed." },
  { id: "optional-omitted", actions: [["hover", optionalTrigger], ["click", toggle]], expected: "Toggle has aria-pressed=false; the setting label remains and its trigger, SVG and popup are absent." },
  { id: "optional-restored", actions: [["click", toggle], ["click", toggle]], expected: "Toggle has aria-pressed=true; the optional trigger and SVG return with aria-expanded=false." },
  { id: "optional-reopened", actions: [["click", toggle], ["click", toggle], ["hover", optionalTrigger]], expected: "The restored trigger has aria-expanded=true and shows the original help." },
] as const satisfies readonly { id: string; actions: readonly Action[]; expected: string }[];
