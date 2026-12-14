import type { AutocompleteKind } from "@/components/chat/composer/language/triggers";

export type ComposerAutocompletePopupsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    open: AutocompleteKind | null;
    query: string;
    overlayPosition: { top: number; left: number; width: number; place: "above" | "below"; maxHeight: number } | null;
  };
};

export const COMPOSER_POPUPS_FRAME_HEIGHT = 340;

const state = (
  id: string,
  open: AutocompleteKind | null,
  query: string,
  extra: { width?: number; direction?: "ltr" | "rtl"; overlayPosition?: ComposerAutocompletePopupsState["props"]["overlayPosition"] } = {},
): ComposerAutocompletePopupsState => ({
  id,
  width: extra.width ?? 520,
  direction: extra.direction ?? "ltr",
  props: { open, query, overlayPosition: extra.overlayPosition ?? null },
});

export const composerAutocompletePopupsStates: readonly ComposerAutocompletePopupsState[] = [
  state("composer-popups-closed", null, ""),
  state("composer-popups-command", "command", "rev"),
  state("composer-popups-skill", "skill", "pdf"),
  state("composer-popups-snippet", "snippet", "sig"),
  state("composer-popups-mention", "mention", "zzz"),
  state("composer-popups-emoji", "emoji", "smi"),
  state("composer-popups-caret-above", "mention", "zzz", { overlayPosition: { top: 300, left: 40, width: 360, place: "above", maxHeight: 240 } }),
  state("composer-popups-caret-below", "emoji", "smi", { overlayPosition: { top: 24, left: 40, width: 360, place: "below", maxHeight: 200 } }),
  state("composer-popups-rtl", "mention", "zzz", { direction: "rtl" }),
];
