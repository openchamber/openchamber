import { effect, Overlay, signal, Text, untracked, View } from "nsh";
import type { Bounds } from "nsh";
import type { DecorationHoverEvent, DecorationPressEvent } from "nsh/base";
import type { Chip } from "openchamber-native";

import { t } from "../../lib/i18n";
import type { Attachment } from "./attachments";
import { chipKey, chipLabel } from "./decorations";
import type { LinkChip } from "./editor-files";

const CHIP_TIP_DELAY_MS = 500;

type Tip = { anchor: Bounds; text: string };

function isMention(chip: Chip): boolean {
  return chip.kind === "agent" || chip.kind === "file" || chip.kind === "folder";
}

function title(chip: Chip, text: string, hint?: string): string {
  const label = chipLabel(chip, text);
  if (chip.kind === "missing") {
    return `${label}\n${t("chat.chatInput.attachment.unavailable")}`;
  }
  if (chip.kind === "attachment" || chip.kind === "session") return hint ?? label;
  const named = text.slice(chip.start, chip.end);
  return isMention(chip) ? `${named}\n${t("chat.chatInput.mentionChip.editHint")}` : named;
}

export function chipInteraction(options: {
  text: () => string;
  attachments: () => Attachment[];
  openAttachment: (attachment: Attachment) => void;
  linkOf: (chip: Chip) => LinkChip | undefined;
  openLink: (link: string) => void;
  editMention: (name: string, end: number) => void;
}) {
  const tip = signal<Tip | null>(null);
  let chips: Chip[] = [];
  let hover: { key: string; tip: Tip } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const chipOf = (key: string | null) => chips.find((_, index) => chipKey(index) === key);

  const hide = () => {
    clearTimeout(timer);
    hover = null;
    tip.set(null);
  };
  effect(() => hide);

  return {
    tip,
    hide,
    replaceChips(list: Chip[]) {
      chips = list;
      if (!hover) return;
      const chip = chipOf(hover.key);
      if (!chip || title(chip, options.text(), options.linkOf(chip)?.hint) !== hover.tip.text) hide();
    },
    onHover({ key, start, end, pageBounds }: DecorationHoverEvent) {
      const chip = chipOf(key);
      if (key === null || !chip || chip.start !== start || chip.end !== end || !pageBounds) {
        hide();
        return;
      }
      const next = { anchor: pageBounds, text: title(chip, options.text(), options.linkOf(chip)?.hint) };
      if (hover?.key === key && hover.tip.text === next.text) {
        hover.tip = next;
        if (untracked(tip)) tip.set(next);
        return;
      }
      hide();
      hover = { key, tip: next };
      timer = setTimeout(() => {
        if (hover) tip.set(hover.tip);
      }, CHIP_TIP_DELAY_MS);
    },
    onPress({ key, start, end, clicks }: DecorationPressEvent) {
      hide();
      const chip = chipOf(key);
      if (!chip || chip.start !== start || chip.end !== end) return;
      const text = options.text();
      if (clicks === 1 && chip.kind === "attachment") {
        const name = chipLabel(chip, text).toLowerCase();
        const attachment = options.attachments().find((a) => a.filename.trim().toLowerCase() === name);
        if (attachment) options.openAttachment(attachment);
      }
      const link = clicks === 1 ? options.linkOf(chip) : undefined;
      if (link?.icon) options.openLink(link.link);
      if (clicks === 2 && isMention(chip)) {
        const named = text.slice(chip.start + 1, chip.end);
        options.editMention(chip.kind === "agent" ? named.toLowerCase() : named, chip.end);
      }
    },
  };
}

export function ChipTooltip(props: { tip: Tip }) {
  return (
    <Overlay anchor={props.tip.anchor} placement="top" align="center" offset={4}>
      <View
        testID="chip-tip"
        class="pointer-events-none max-w-[320px] rounded-xl border border-oc-edge bg-oc-glass-tooltip px-3 py-1.5"
      >
        <Text class="text-[12.5px] leading-[18px] text-surface-elevated-foreground">{props.tip.text}</Text>
      </View>
    </Overlay>
  );
}
