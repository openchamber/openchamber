import { computed, effect, keyboardFrame, platform, safeAreaInsets, Scroll, signal, Text, untracked, View, windowSize } from "nsh";

import type { JsonValue } from "@/lib/opencode/model";
import {
  draftWorkflowArgs,
  hasWorkflowArgs,
  readWorkflowArgs,
  type WorkflowArgDraft,
  type WorkflowArgs,
  type WorkflowArgsProblem,
  type WorkflowArgsSpec,
  type WorkflowArgSpec,
} from "@/lib/workflows/args";

import { phoneSurface } from "../host/phone-surface";
import { direction, t } from "../lib/i18n";
import type { I18nKey } from "../lib/i18n";
import { Button } from "./button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { Select } from "./select";
import { Switch } from "./switch";
import { Textarea } from "./textarea";

export type WorkflowRunRequest = {
  title: string;
  notes: string[];
  spec: WorkflowArgsSpec | null;
  from?: JsonValue;
  run: (args: WorkflowArgs | undefined) => Promise<void>;
};

export type WorkflowRunDialogProps = {
  request: WorkflowRunRequest | null;
  onClose: () => void;
  testID?: string;
};

const PROBLEM_KEYS = {
  required: "workflows.panel.args.required",
  number: "workflows.panel.args.number",
  integer: "workflows.panel.args.integer",
  choice: "workflows.panel.args.choice",
} as const satisfies Record<WorkflowArgsProblem["kind"], I18nKey>;

const EMPTY_DRAFT: WorkflowArgDraft = { text: {}, flags: {} };

type ArgFieldProps = {
  name: string;
  spec: WorkflowArgSpec;
  draft: WorkflowArgDraft;
  onText: (value: string) => void;
  onFlag: (value: boolean) => void;
  onSubmit?: () => void;
  testID?: string;
};

const sub = (testID: string | undefined, part: string) => (testID ? `${testID}-${part}` : undefined);

const isTextArea = (spec: WorkflowArgSpec) => spec.type === "text" || (spec.type === "array" && (spec.items ?? "string") === "string");
const choicesOf = (spec: WorkflowArgSpec) => (spec.type !== "array" ? spec.enum : undefined);
const isTextField = (spec: WorkflowArgSpec) => spec.type !== "boolean" && !choicesOf(spec);
const isSingleLine = (spec: WorkflowArgSpec) => isTextField(spec) && !isTextArea(spec);
const isOptional = (spec: WorkflowArgSpec) => !spec.required && spec.type !== "boolean";

function ArgLabel(props: { name: string; spec: WorkflowArgSpec }) {
  return (
    <View class="min-w-0 shrink flex-col gap-0.5">
      <View class="min-w-0 flex-row items-baseline gap-2">
        <Text class="min-w-0 shrink font-mono text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground" style={{ writingDirection: "ltr" }}>
          {props.name}
        </Text>
        {isOptional(props.spec) ? (
          <Text class="shrink-0 text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{t("workflows.panel.args.optional")}</Text>
        ) : null}
      </View>
      {props.spec.description ? (
        <Text class="text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground" style={{ writingDirection: "auto" }}>
          {props.spec.description}
        </Text>
      ) : null}
    </View>
  );
}

function ArgField(props: ArgFieldProps) {
  const text = () => props.draft.text[props.name] ?? "";
  const label = () => [
    props.name,
    isOptional(props.spec) ? t("workflows.panel.args.optional") : "",
    props.spec.description,
  ].filter(Boolean).join(" ");
  if (props.spec.type === "boolean") {
    return (
      <View testID={props.testID} class="min-w-0 flex-row items-start justify-between gap-3">
        <ArgLabel name={props.name} spec={props.spec} />
        <Switch
          testID={sub(props.testID, "control")}
          label={label()}
          checked={props.draft.flags[props.name] === true}
          onChange={(value) => props.onFlag(value)}
        />
      </View>
    );
  }
  const choices = choicesOf(props.spec);
  const options = choices?.map((choice) => ({ value: String(choice), title: String(choice) }));
  return (
    <View testID={props.testID} class="min-w-0 flex-col gap-1">
      <ArgLabel name={props.name} spec={props.spec} />
      {options ? (
        <Select
          testID={sub(props.testID, "control")}
          label={label()}
          options={options}
          value={text()}
          placeholder={text()}
          onValueChange={(next) => props.onText(next)}
          triggerClass={`w-fit max-w-full ${text() && !options.some(({ value }) => value === text()) ? "text-foreground" : ""}`}
          popupClass="min-w-[128px]"
        />
      ) : isTextArea(props.spec) ? (
        <Textarea
          testID={sub(props.testID, "control")}
          accessibilityLabel={label()}
          resizeLabel={t("textarea.resizeHandleAria")}
          fieldMinHeight={94}
          value={text()}
          onChange={(next) => props.onText(next)}
          placeholder={props.spec.type === "array" ? t("workflows.panel.args.lineHint") : undefined}
        />
      ) : (
        <Input
          testID={sub(props.testID, "control")}
          label={label()}
          value={text()}
          placeholder={props.spec.type === "array" ? t("workflows.panel.args.listHint") : undefined}
          onChange={(next) => props.onText(next)}
          onSubmit={props.onSubmit}
        />
      )}
    </View>
  );
}

export function WorkflowRunDialog(props: WorkflowRunDialogProps) {
  const spec = () => (props.request && hasWorkflowArgs(props.request.spec) ? props.request.spec : null);
  const fields = computed(() => Object.entries(spec() ?? {}));
  const draft = signal<WorkflowArgDraft>(EMPTY_DRAFT);
  const error = signal<string | null>(null);
  const busy = signal(false);

  effect(() => {
    const request = props.request;
    const current = request && hasWorkflowArgs(request.spec) ? request.spec : null;
    untracked(() => {
      draft.set(current ? draftWorkflowArgs(current, request?.from) : EMPTY_DRAFT);
      error.set(null);
      busy.set(false);
    });
  });

  const submit = async () => {
    const request = props.request;
    if (!request) return;
    const currentSpec = spec();
    let args: WorkflowArgs | undefined;
    if (currentSpec) {
      const read = readWorkflowArgs(currentSpec, draft());
      if (read.problem) {
        error.set(t(PROBLEM_KEYS[read.problem.kind], { name: read.problem.name }));
        return;
      }
      args = read.args;
    }
    busy.set(true);
    error.set(null);
    try {
      await request.run(args);
      props.onClose();
    } catch (failure) {
      error.set(failure instanceof Error ? failure.message : String(failure));
      busy.set(false);
    }
  };

  const implicitSubmit = computed(() => fields().filter(([, arg]) => isSingleLine(arg)).length === 1);
  const close = () => {
    if (!busy()) props.onClose();
  };
  const notes = () => props.request?.notes ?? [];
  const sheet = () => phoneSurface() && Math.min(windowSize().width, windowSize().height) < 600 && !(platform.os === "ios" && platform.idiom === "pad");
  const insets = safeAreaInsets();
  const keyboard = () => (sheet() ? keyboardFrame().height : 0);
  const bottomInset = () => (!sheet() || keyboard() > 0 ? 0 : platform.os === "android" ? insets().bottom : Math.min(12, insets().bottom));

  return (
    <Dialog
      open={props.request !== null}
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        testID={sub(props.testID, "popup")}
        backdropTestID={sub(props.testID, "backdrop")}
        role="dialog"
        class={sheet() ? "max-w-lg" : "max-w-md"}
        sheet={sheet()}
        layerStyle={sheet() ? { direction: direction(), paddingBottom: keyboard() } : { direction: direction() }}
        showCloseButton={false}
        closeOnEscape={!busy()}
        closeOnBackdropPress={!busy()}
        accessibilityLabel={props.request?.title}
        accessibilityDescription={notes().join(" ")}
      >
        <DialogHeader testID={sub(props.testID, "header")}>
          <DialogTitle testID={sub(props.testID, "title")}>{props.request?.title ?? ""}</DialogTitle>
          <View testID={sub(props.testID, "description")} class={`flex-col gap-1 text-muted-foreground ${sheet() ? "text-start" : "text-center sm:text-start"}`}>
            {notes().map((note, index) => (
              <Text testID={sub(props.testID, `note-${index}`)} class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]">
                {note}
              </Text>
            ))}
          </View>
        </DialogHeader>
        {spec() ? (
          <Scroll testID={sub(props.testID, "form")} class="min-h-0 shrink" contentClass="flex-col gap-3 py-1" style={{ maxHeight: windowSize().height * 0.5 }}>
            {fields().map(([name, arg]) => (
              <ArgField
                testID={sub(props.testID, `arg-${name}`)}
                name={name}
                spec={arg}
                draft={draft()}
                onText={(value) => draft.set({ ...draft(), text: { ...draft().text, [name]: value } })}
                onFlag={(value) => draft.set({ ...draft(), flags: { ...draft().flags, [name]: value } })}
                onSubmit={implicitSubmit() ? () => void submit() : undefined}
              />
            ))}
          </Scroll>
        ) : null}
        {error() ? (
          <Text testID={sub(props.testID, "error")} class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-error" style={{ writingDirection: "auto" }}>
            {error() ?? ""}
          </Text>
        ) : null}
        <DialogFooter testID={sub(props.testID, "footer")}>
          <Button
            testID={sub(props.testID, "cancel")}
            size="sm"
            variant="outline"
            disabled={busy()}
            onPress={close}
            label={t("dialog.common.actions.cancel")}
          />
          <Button
            testID={sub(props.testID, "confirm")}
            size="sm"
            disabled={busy()}
            onPress={() => void submit()}
            label={t("workflows.panel.saved.confirmAction")}
          />
        </DialogFooter>
        <View
          testID={sub(props.testID, "close")}
          role="button"
          accessibilityLabel={t("dialog.common.actions.close")}
          onPress={close}
          class="absolute top-2.5 end-2.5 z-10 size-7 max-[1025px]:pointer-coarse:size-9 items-center justify-center rounded-md text-muted-foreground hover:text-foreground active:bg-interactive-active active:text-foreground"
        >
          <Icon name="close" class="size-4" />
        </View>
        {bottomInset() > 0 ? <View class="-mt-4 shrink-0" style={{ height: bottomInset() }} /> : null}
      </DialogContent>
    </Dialog>
  );
}
