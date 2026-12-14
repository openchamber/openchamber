import { Clipboard, computed, inputModality, signal, Text, View } from "nsh";

import type { WorkflowRun, WorkflowRunDetail } from "@/lib/workflows/model";
import { readResult } from "@/lib/workflows/resultModel";

import { t } from "../lib/i18n";
import { BusyDots } from "./busy-dots";
import { Button } from "./button";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";
import { toast } from "./toast";
import { Tooltip } from "./tooltip";
import { WorkflowStructuredResult } from "./workflow-structured-result";

type ClipboardResult = { ok: true } | { ok: false; error: string };

export type CopyValueButtonProps = {
  value: string;
  label: string;
  copyTextToClipboard?: (value: string) => Promise<ClipboardResult>;
  testID?: string;
};

async function copyNativeText(value: string): Promise<ClipboardResult> {
  return (await Clipboard.writeText(value)) === "failed"
    ? { ok: false, error: t("settings.mcp.page.toast.clipboardWriteFailed") }
    : { ok: true };
}

export function CopyValueButton(props: CopyValueButtonProps) {
  const keyboardHint = signal(false);
  const closeKeyboardHint = () => keyboardHint.set(false);
  const copy = async () => {
    closeKeyboardHint();
    try {
      const result = await (props.copyTextToClipboard ?? copyNativeText)(props.value);
      if (result.ok) toast.success(t("workflows.panel.copied"));
      else toast.error(result.error);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("settings.mcp.page.toast.clipboardWriteFailed"));
    }
  };
  return (
    <View
      class="shrink-0 self-start"
      onFocusIn={() => keyboardHint.set(inputModality() === "keyboard")}
      onFocusOut={closeKeyboardHint}
      onKeyDown={({ key }) => {
        if (key === "Escape") closeKeyboardHint();
      }}
    >
      <Tooltip
        testID={props.testID && `${props.testID}-tooltip`}
        sideOffset={6}
        open={keyboardHint() ? true : undefined}
        onOpenChange={(open) => {
          if (!open) closeKeyboardHint();
        }}
        content={<Text>{props.label}</Text>}
      >
        <Button
          testID={props.testID}
          size="sm"
          variant="ghost"
          class={`px-2 ${FOCUS_FILL}`}
          accessibilityLabel={props.label}
          onPress={() => void copy()}
        >
          <Icon name="file-copy" class="size-3.5" accessibilityElementsHidden />
        </Button>
      </Tooltip>
    </View>
  );
}

export type WorkflowResultViewProps = {
  run: WorkflowRun;
  detail: WorkflowRunDetail | null;
  failed: boolean;
  narrow: boolean;
  testID?: string;
};

const META = "text-[12.5px] leading-[18px]";

export function WorkflowResultView(props: WorkflowResultViewProps) {
  const result = computed(() => props.detail?.result);
  const node = computed(() => {
    const answer = result();
    return answer?.kind === "json" ? readResult(answer.tree) : null;
  });
  const id = (part: string) => props.testID && `${props.testID}-${part}`;
  const hasError = () => Boolean(props.run.error) && (props.run.state === "failed" || props.run.state === "stopped");
  const errorBox = () => hasError() ? (
    <View
      testID={id("error")}
      class={`mx-3 mt-3 rounded-[9px] px-3 py-2 ${props.run.state === "failed" ? "bg-status-error/10 text-status-error" : "bg-foreground/4"}`}
    >
      <Text class={META} style={{ writingDirection: "auto" }}>{props.run.error}</Text>
    </View>
  ) : null;
  const note = (text: string, loading = false) => (
    <View testID={id("note")} class="px-4 py-6">
      <Text class={`${META} text-muted-foreground`} accessibilityLabel={loading ? text : undefined}>
        {text}{loading ? <BusyDots /> : null}
      </Text>
    </View>
  );

  return () => {
    const state = props.run.state;
    if (state === "awaiting-approval" || state === "running" || state === "waiting") return note(t("workflows.panel.result.pending"));
    if (state === "declined") return note(t("workflows.panel.result.declined"));
    if (!props.detail) return (
      <>
        {errorBox()}
        {props.failed ? note(t("workflows.panel.detail.loadFailed")) : note(t("workflows.panel.agent.loading"), true)}
      </>
    );
    const answer = result();
    if (!answer || (answer.kind === "json" && answer.value === null)) {
      return hasError() ? errorBox() : note(t("workflows.panel.result.none"));
    }
    return (
      <View class="flex-col">
        {errorBox()}
        <View testID={id("body")} class="flex-col gap-2 px-3 py-3 sm:px-4">
          <WorkflowStructuredResult node={node() ?? { kind: "text", text: answer.kind === "text" ? answer.text : "" }} narrow={props.narrow} />
        </View>
      </View>
    );
  };
}
