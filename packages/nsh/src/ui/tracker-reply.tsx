import { cleanup, effect, keymap, platform, signal, Text, untracked, View } from "nsh";

import type { TrackerAPI, TrackerCommentCreateInput, TrackerItem } from "@/lib/api/types";

import { t } from "../lib/i18n";
import { getRuntimeKey } from "../state/runtime-switch";
import { TooltipLabelWithShortcut } from "./action-toolbar/action-toolbar";
import { Button } from "./button";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";
import { Textarea } from "./textarea";
import { toast } from "./toast";
import { Tooltip } from "./tooltip";

export type TrackerReplyDrafts = {
  read: (key: string) => string | undefined;
  write: (key: string, value: string) => void;
};

export type TrackerReplyProps = {
  item: TrackerItem;
  onRefresh: () => void;
  account?: string;
  commentCreate?: TrackerAPI["commentCreate"];
  drafts?: TrackerReplyDrafts;
  shortcut?: string;
  testID?: string;
};

const DEFAULT_SHORTCUT = platform.os === "macos" ? "⌘ + Enter" : "Ctrl + Enter";

function TrackerReplyEditor(props: TrackerReplyProps & { draftKey: string }) {
  const text = signal(untracked(() => props.drafts?.read(props.draftKey) ?? ""));
  const busy = signal(false);
  const fieldFocused = signal(false);
  let mounted = true;
  cleanup(() => { mounted = false; });
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const body = () => text().trim() ? text() : null;

  const change = (next: string) => {
    text.set(next);
    props.drafts?.write(props.draftKey, next);
  };

  const comment = async () => {
    const value = body();
    const post = props.commentCreate;
    if (!value || busy() || !post) return;
    const { item, account, draftKey, drafts, onRefresh } = props;
    const input: TrackerCommentCreateInput = {
      identifier: item.identifier,
      body: value,
      account: account || null,
    };
    if (item.instance) input.instance = item.instance;
    const reference = item.identifier;
    busy.set(true);
    try {
      const result = await post(item.provider, input);
      if (!result.connected || !result.comment) {
        toast.error(t("sourceBoard.reply.toast.commentFailed", { reference }));
        return;
      }
      if (drafts?.read(draftKey) === value) drafts.write(draftKey, "");
      if (mounted && text() === value) text.set("");
      toast.success(t("sourceBoard.reply.toast.commented", { reference }));
      onRefresh();
    } catch (error) {
      toast.error(t("sourceBoard.reply.toast.commentFailed", { reference }), {
        description: error instanceof Error ? error.message : String(error),
      });
    } finally {
      if (mounted) busy.set(false);
    }
  };

  effect(() => {
    if (!fieldFocused()) return;
    const submit = () => void comment();
    return keymap.bind({ "ctrl+enter": submit, "cmd+enter": submit }, {
      when: "always",
      overFocused: true,
      forFocus: true,
    });
  });

  return (
    <View testID={props.testID} role="region" accessibilityLabel={t("sourceBoard.reply.label")}
      class="flex-col gap-2 border-t border-oc-edge pt-4">
      <View onFocusIn={() => fieldFocused.set(true)} onFocusOut={() => fieldFocused.set(false)}>
        <Textarea testID={id("textarea")} value={text()} onChange={change} disabled={busy()}
          placeholder={t("sourceBoard.reply.placeholder")} accessibilityLabel={t("sourceBoard.reply.label")}
          resizeLabel={t("textarea.resizeHandleAria")} />
      </View>
      <View class="flex-row flex-wrap items-center justify-end gap-2">
        <Tooltip sideOffset={6} testID={id("tooltip")} triggerTestID={id("trigger")}
          content={<TooltipLabelWithShortcut label={t("sourceBoard.reply.comment")} shortcut={props.shortcut ?? DEFAULT_SHORTCUT} />}>
          <Button testID={id("submit")} size="sm" class={`px-2 ${FOCUS_FILL}`} accessibilityLabel={t("sourceBoard.reply.comment")}
            disabled={busy() || !body()} onPress={() => void comment()}>
            <Icon testID={busy() ? id("posting") : undefined} name={busy() ? "loader-4" : "chat-1"}
              class={`size-3.5 ${busy() ? "animate-spin" : ""}`} />
            <Text>{t("sourceBoard.reply.comment")}</Text>
          </Button>
        </Tooltip>
      </View>
    </View>
  );
}

export function TrackerReply(props: TrackerReplyProps) {
  const key = () => JSON.stringify([
    getRuntimeKey(), props.item.provider, props.item.instance || "", props.account ?? "", props.item.identifier,
  ]);
  return (
    <Each of={[key()]}>{(draftKey) => <TrackerReplyEditor {...props} draftKey={draftKey()} />}</Each>
  );
}
