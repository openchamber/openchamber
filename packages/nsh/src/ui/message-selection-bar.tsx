import { effect, signal, Text, untracked, View } from "nsh";
import { selectionImageExportLabelKey } from "@/components/chat/message/imageExportTarget";
import type { DictationStatusActions, FieldRecordingView } from "@/lib/dictation/fieldDictation";
import type { I18nKey } from "@/lib/i18n";
import type { ImageExportTarget } from "@/stores/useUIStore";

import { t, translate } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { DictationStatusControls } from "./dictation-status-controls";
import { dialogOpen } from "./dialog/open-dialogs";
import { menuOpen } from "./dropdown-menu/menu-window-dismiss";
import { Icon } from "./icon";
import { plainToast as toast } from "./toast";
import { Tooltip } from "./tooltip";
import { bindEscapeWithHint } from "./tooltip-escape";

export type MessageSelectionExportKind = "image" | "markdown";

export type MessageSelectionImageToast = { key: I18nKey; tone: "success" | "warning" | "error" };

export type MessageSelectionExportOutcome = "done" | "canceled" | "missing" | "stale" | "copyFailed" | MessageSelectionImageToast;

export type MessageSelectionRecording = { view: FieldRecordingView; actions: DictationStatusActions | null | undefined };

export type MessageSelectionBarProps = {
  sessionId: string;
  directory: string | null;
  isMobile: boolean;
  radius: string;
  selectedCount?: number;
  onEnd?: () => void;
  exportSelection?: (kind: MessageSelectionExportKind) => Promise<MessageSelectionExportOutcome>;
  copyOnly?: boolean;
  imageTarget?: ImageExportTarget;
  recording?: MessageSelectionRecording | null;
  testID?: string;
};

const SURFACE =
  "bg-oc-composer-background text-surface-elevated-foreground inset-ring-[0.5px] inset-ring-black/14 shadow-[0_1px_2px_-0.5px_rgba(0,0,0,0.06),0_4px_10px_-2px_rgba(0,0,0,0.07)] dark:inset-ring-white/8 dark:shadow-[0_0_0_0.5px_rgba(0,0,0,0.55),0_2px_4px_0_rgba(0,0,0,0.25)]";

const GHOST_ICON_BUTTON = "size-8 rounded-[7px] items-center justify-center text-muted-foreground hover:bg-btn-ghost-bg-hover hover:text-foreground";

const radiusOf = (radius: string) => {
  const value = Number.parseFloat(radius);
  return Number.isFinite(value) ? value : 0;
};

export function MessageSelectionBar(props: MessageSelectionBarProps) {
  const busy = signal<MessageSelectionExportKind | null>(null);
  const count = () => props.selectedCount ?? 0;
  const nothingSelected = () => count() === 0;
  const end = () => props.onEnd?.();
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);

  effect(() => {
    if (!props.onEnd || dialogOpen() || menuOpen()) return;
    return bindEscapeWithHint(end);
  });

  const runExport = async (kind: MessageSelectionExportKind) => {
    if (untracked(busy) || untracked(count) === 0 || !props.exportSelection) return;
    busy.set(kind);
    try {
      const outcome = await props.exportSelection(kind);
      if (outcome === "missing") toast.error(t("chat.messageSelection.toast.missing"));
      else if (outcome === "copyFailed") toast.error(t("chat.messageSelection.toast.copyFailed"));
      else if (outcome === "done") toast.success(t(kind === "markdown" ? "chat.messageSelection.toast.copied" : "chat.messageBody.toast.imageSaved"));
      else if (outcome !== "canceled" && outcome !== "stale") toast[outcome.tone](translate(outcome.key));
    } catch {
      toast.error(t(kind === "image" ? "chat.messageBody.toast.generateImageFailed" : "chat.messageSelection.toast.copyFailed"));
    } finally {
      busy.set(null);
    }
  };

  const buttonSize = () => (props.isMobile ? "lg" : "default");
  const iconOnly = () => props.isMobile && Boolean(props.recording);
  const imageTarget = () => props.imageTarget ?? "file";
  const truncateImageLabel = () => props.isMobile && imageTarget() !== "file" && !iconOnly();
  const countLabel = () => t("chat.messageSelection.count", { count: count() });

  return (
    <View testID={props.testID} class={`flex-row items-center gap-2 p-2 ${SURFACE}`} style={{ borderRadius: radiusOf(props.radius) }}>
      <Tooltip sideOffset={6} content={t("chat.messageSelection.cancel")}>
        <Button
          testID={part("cancel")}
          variant="ghost"
          size="icon"
          class={cx("shrink-0 text-muted-foreground hover:text-foreground", props.isMobile && "size-9")}
          accessibilityLabel={t("chat.messageSelection.cancel")}
          onPress={end}
        >
          <Icon name="close" class="size-4" />
        </Button>
      </Tooltip>
      <Text
        testID={part("count")}
        accessibilityLiveRegion="polite"
        accessibilityLabel={nothingSelected() ? undefined : countLabel()}
        class={cx("min-w-0 flex-1 truncate text-[13.5px] leading-[20px] tabular-nums", nothingSelected() ? "text-muted-foreground" : "text-foreground")}
      >
        {nothingSelected() ? t("chat.messageSelection.empty") : props.isMobile ? String(count()) : countLabel()}
      </Text>
      {props.recording ? (
        <View class="min-w-0 shrink-0 flex-row items-center gap-1.5 text-muted-foreground">
          <DictationStatusControls
            view={props.recording.view}
            actions={props.recording.actions}
            buttonClassName={cx(GHOST_ICON_BUTTON, props.isMobile && "size-9")}
          />
        </View>
      ) : null}
      <Button
        testID={part("markdown")}
        variant="outline"
        size={iconOnly() ? "icon" : buttonSize()}
        class={cx("shrink-0", iconOnly() && "size-9")}
        accessibilityLabel={t(props.isMobile && !iconOnly() ? "chat.messageSelection.copyMarkdownShort" : "chat.messageSelection.copyMarkdown")}
        disabled={nothingSelected() || busy() !== null}
        onPress={() => void runExport("markdown")}
      >
        {busy() === "markdown" ? <Icon name="loader-4" class="size-4 animate-spin" /> : <Icon name="file-copy" class="size-4" />}
        {iconOnly() ? null : <Text>{t(props.isMobile ? "chat.messageSelection.copyMarkdownShort" : "chat.messageSelection.copyMarkdown")}</Text>}
      </Button>
      {props.copyOnly ? null : <Button
        testID={part("image")}
        variant="default"
        size={iconOnly() ? "icon" : buttonSize()}
        class={cx(truncateImageLabel() ? "min-w-0" : "shrink-0", iconOnly() && "size-9")}
        accessibilityLabel={translate(selectionImageExportLabelKey(imageTarget(), props.isMobile && !iconOnly()))}
        disabled={nothingSelected() || busy() !== null}
        onPress={() => void runExport("image")}
      >
        {busy() === "image" ? <Icon name="loader-4" class="size-4 animate-spin" /> : <Icon name={imageTarget() === "clipboard" ? "file-copy" : "image-download"} class="size-4" />}
        {iconOnly() ? null : <Text class={truncateImageLabel() ? "min-w-0 truncate" : undefined}>{translate(selectionImageExportLabelKey(imageTarget(), props.isMobile))}</Text>}
      </Button>}
    </View>
  );
}
