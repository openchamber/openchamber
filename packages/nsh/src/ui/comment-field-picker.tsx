import { useUIStore } from "@/stores/useUIStore";
import { direction } from "../lib/i18n";
import { select } from "../state/bind";
import { emojiInlinePicker } from "./emoji-inline-picker";
import { snippetInlinePicker } from "./snippet-inline-picker";
import { useInlinePicker } from "./use-inline-picker";
import type { InlinePickerControls, InlinePickerHost } from "./use-inline-picker";

const COMMENT_PICKERS = [snippetInlinePicker, emojiInlinePicker];
const COMMENT_PICKERS_WITHOUT_SNIPPETS = [emojiInlinePicker];

export function useCommentFieldPicker(host: Omit<InlinePickerHost, "pickers" | "rightToLeft">): InlinePickerControls {
  const snippets = select(useUIStore, (state) => state.snippetPickerEnabled);
  return useInlinePicker({
    ...host,
    get textClass() { return host.textClass; },
    get testID() { return host.testID; },
    get pickers() { return snippets() ? COMMENT_PICKERS : COMMENT_PICKERS_WITHOUT_SNIPPETS; },
    get rightToLeft() { return direction() === "rtl"; },
  });
}
