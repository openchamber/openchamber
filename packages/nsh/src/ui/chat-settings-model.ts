import { useUIStore, type ChatWidth, type ImageExportTarget } from "@/stores/useUIStore";

import { translate, type I18nKey } from "../lib/i18n";
import { select } from "../state/bind";

export type ChipOption<T extends string> = { id: T; labelKey: I18nKey };

export const USER_MESSAGE_RENDERING_OPTIONS: ChipOption<"markdown" | "plain">[] = [
  { id: "markdown", labelKey: "settings.openchamber.visual.option.userMessageRendering.markdown.label" },
  { id: "plain", labelKey: "settings.openchamber.visual.option.userMessageRendering.plain.label" },
];

export const MERMAID_RENDERING_OPTIONS: ChipOption<"svg" | "ascii">[] = [
  { id: "svg", labelKey: "settings.openchamber.visual.option.mermaidRendering.svg.label" },
  { id: "ascii", labelKey: "settings.openchamber.visual.option.mermaidRendering.ascii.label" },
];

export const DIFF_LAYOUT_OPTIONS: ChipOption<"dynamic" | "inline" | "side-by-side">[] = [
  { id: "dynamic", labelKey: "settings.openchamber.visual.option.diffLayout.dynamic.label" },
  { id: "inline", labelKey: "settings.openchamber.visual.option.diffLayout.inline.label" },
  { id: "side-by-side", labelKey: "settings.openchamber.visual.option.diffLayout.sideBySide.label" },
];

export const CHAT_WIDTH_OPTIONS: ChipOption<ChatWidth>[] = [
  { id: "default", labelKey: "settings.openchamber.visual.option.chatWidth.default.label" },
  { id: "wider", labelKey: "settings.openchamber.visual.option.chatWidth.wider.label" },
  { id: "full", labelKey: "settings.openchamber.visual.option.chatWidth.full.label" },
];
export const IMAGE_EXPORT_TARGET_OPTIONS: ChipOption<ImageExportTarget>[] = [
  { id: "file", labelKey: "settings.openchamber.visual.option.imageExportTarget.file.label" },
  { id: "clipboard", labelKey: "settings.openchamber.visual.option.imageExportTarget.clipboard.label" },
  { id: "both", labelKey: "settings.openchamber.visual.option.imageExportTarget.both.label" },
];
export const NESTED_OPTION_CLASS = "ps-6";

export const chipOptions = <T extends string>(options: ChipOption<T>[]) => options.map((option) => ({ value: option.id, label: translate(option.labelKey) }));

export const ui = <T,>(selector: (state: ReturnType<typeof useUIStore.getState>) => T) => select(useUIStore, selector);

export const store = () => useUIStore.getState();
