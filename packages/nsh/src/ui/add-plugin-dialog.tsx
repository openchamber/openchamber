import { computed, effect, Scroll, signal, Text, View } from "nsh";
import { z } from "zod";

import type { PluginScope, usePluginsStore } from "@/stores/usePluginsStore";

import { direction, t } from "../lib/i18n";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { Radio } from "./radio";
import { SortableTabsStrip } from "./sortable-tabs-strip";
import { Textarea } from "./textarea";
import { toast } from "./toast";

type PluginActions = Pick<ReturnType<typeof usePluginsStore.getState>, "createEntry" | "createFile">;
type PluginOptions = NonNullable<Parameters<PluginActions["createEntry"]>[0]["options"]>;

export type AddPluginDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultScope?: PluginScope;
  hasProjectScope?: boolean;
  createEntry?: PluginActions["createEntry"];
  createFile?: PluginActions["createFile"];
  testID?: string;
};

const TABS = ["npm", "path", "file"] as const;
type TabKey = (typeof TABS)[number];
const SCOPES = ["user", "project"] as const;
const FILENAME_PATTERN = /^[a-z0-9][a-z0-9-_.]*\.(js|ts|mjs|cjs)$/;
const LABEL = "text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const OPTIONS_HEIGHT = "h-[9.0625rem]";
const CONTENT_HEIGHT = "h-[23.5rem]";

const pluginOptions = z.custom<PluginOptions>(
  (parsed) => parsed !== null && parsed !== undefined && Object.getPrototypeOf(parsed) === Object.prototype,
);

function parseOptions(raw: string): { ok: true; value?: PluginOptions } | { ok: false } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true };
  try {
    const parsed = pluginOptions.safeParse(JSON.parse(trimmed));
    return parsed.success ? { ok: true, value: parsed.data } : { ok: false };
  } catch {
    return { ok: false };
  }
}

export function AddPluginDialog(props: AddPluginDialogProps) {
  const tab = signal<TabKey>("npm");
  const scope = signal<PluginScope>(props.defaultScope ?? "user");
  const spec = signal("");
  const specRejected = signal(false);
  const optionsJson = signal("");
  const fileName = signal("");
  const content = signal("");
  const submitting = signal(false);
  const focusSpec = signal(true);

  const resetForm = (defaultScope: PluginScope) => {
    spec.set("");
    specRejected.set(false);
    optionsJson.set("");
    fileName.set("");
    content.set("");
    scope.set(defaultScope);
  };
  effect(() => {
    const open = props.open;
    const defaultScope = props.defaultScope ?? "user";
    if (open) {
      focusSpec.set(true);
      tab.set("npm");
      resetForm(defaultScope);
    }
  });

  const selectTab = (id: string) => {
    const next = TABS.find((item) => item === id);
    if (next === undefined || tab() === next) return;
    focusSpec.set(false);
    tab.set(next);
    resetForm(props.defaultScope ?? "user");
  };
  const selectScope = (next: PluginScope) => {
    if (!submitting()) scope.set(next);
  };

  const optionsResult = computed(() => parseOptions(optionsJson()));
  const specEmpty = () => spec().trim() === "";
  const fileNameInvalid = () => fileName().trim() !== "" && !FILENAME_PATTERN.test(fileName().trim());
  const submitDisabled = () => submitting() || !optionsResult().ok || (tab() === "file"
    ? fileName().trim() === "" || fileNameInvalid() || content().trim() === ""
    : specEmpty());

  const submit = async () => {
    if (submitDisabled()) return;
    const options = optionsResult();
    if (!options.ok) return;
    submitting.set(true);
    try {
      const result = tab() === "file"
        ? await props.createFile?.({ fileName: fileName().trim(), content: content(), scope: scope() })
        : await props.createEntry?.({ spec: spec().trim(), options: options.value, scope: scope() });
      if (result?.ok) {
        toast.success(result.message || t("settings.plugins.toast.created"));
        if (result.reloadFailed) toast.warning(t("settings.plugins.toast.reloadFailed"));
        props.onOpenChange(false);
      } else if (result?.invalidSpec) {
        specRejected.set(true);
      } else {
        toast.error(result?.message || t("settings.plugins.sidebar.toast.deleteFailed"));
      }
    } finally {
      submitting.set(false);
    }
  };

  const changeOpen = (open: boolean) => {
    if (open || !submitting()) props.onOpenChange(open);
  };
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const resizeLabel = () => t("textarea.resizeHandleAria");
  const submitLabel = () => t("settings.plugins.dialog.add.action.submit");

  return (
    <Dialog open={props.open} onOpenChange={changeOpen}>
      <DialogContent
        testID={props.testID}
        backdropTestID={id("backdrop")}
        class="max-w-xl overflow-hidden"
        layerStyle={{ direction: direction() }}
        closeOnEscape={!submitting()}
        closeOnBackdropPress={!submitting()}
      >
        <DialogHeader>
          <DialogTitle>{t("settings.plugins.dialog.add.title")}</DialogTitle>
          <DialogDescription>{t("settings.plugins.sidebar.empty.description")}</DialogDescription>
        </DialogHeader>
        <View class="h-8 shrink-0">
          <SortableTabsStrip
            testID={id("tabs")}
            items={TABS.map((item) => ({ id: item, label: t(`settings.plugins.dialog.add.tab.${item}`) }))}
            activeId={tab()}
            label={t("sortableTabsStrip.aria.tabs")}
            closeLabel={(label) => t("contextPanel.tab.closeTabAria", { label })}
            onSelect={selectTab}
            layoutMode="fit"
            variant="active-pill"
            pillSize="form"
            direction={direction()}
          />
        </View>
        <Scroll class="min-h-0 shrink" contentClass="gap-4">
          {tab() !== "file" ? (
            <>
              <View class="gap-1.5">
                <Text class={LABEL}>{t("settings.plugins.page.field.spec")}</Text>
                <Input
                  testID={id("spec")}
                  autoFocus={focusSpec() && !submitting()}
                  inputClass="md:text-[13.5px] md:leading-[20px] md:max-[1025px]:pointer-coarse:text-[16px] md:max-[1025px]:pointer-coarse:leading-[23px]"
                  label={t("settings.plugins.page.field.spec")}
                  placeholder={t("settings.plugins.page.field.spec.placeholder")}
                  value={spec()}
                  onFocus={() => focusSpec.set(false)}
                  onChange={(value) => {
                    spec.set(value);
                    specRejected.set(false);
                  }}
                  invalid={specRejected()}
                  disabled={submitting()}
                />
                {specEmpty() ? (
                  <Text testID={id("spec-required")} class={`${META} text-muted-foreground`}>{t("settings.plugins.validation.specRequired")}</Text>
                ) : null}
                {specRejected() ? (
                  <Text testID={id("spec-rejected")} class={`${META} text-status-error`}>{t("settings.plugins.validation.specUnloadable")}</Text>
                ) : null}
              </View>
              <View class="gap-1.5">
                <Text class={LABEL}>{t("settings.plugins.page.field.options")}</Text>
                <View style={{ direction: "ltr" }}>
                  <Textarea
                    testID={id("options")}
                    value={optionsJson()}
                    onChange={(value) => optionsJson.set(value)}
                    accessibilityLabel={t("settings.plugins.page.field.options")}
                    resizeLabel={resizeLabel()}
                    class="font-mono md:text-[13.5px] md:leading-[20px] md:max-[1025px]:pointer-coarse:text-[16px] md:max-[1025px]:pointer-coarse:leading-[23px]"
                    outerClass={OPTIONS_HEIGHT}
                    hasError={!optionsResult().ok}
                    disabled={submitting()}
                  />
                </View>
                {!optionsResult().ok ? (
                  <Text testID={id("options-invalid")} class={`${META} text-status-error`}>{t("settings.plugins.page.field.options.invalidJson")}</Text>
                ) : null}
              </View>
            </>
          ) : (
            <>
              <View class="gap-1.5">
                <Text class={LABEL}>{t("settings.plugins.page.field.fileName")}</Text>
                <Input
                  testID={id("filename")}
                  inputClass="md:text-[13.5px] md:leading-[20px] md:max-[1025px]:pointer-coarse:text-[16px] md:max-[1025px]:pointer-coarse:leading-[23px]"
                  label={t("settings.plugins.page.field.fileName")}
                  placeholder="my-plugin.ts"
                  value={fileName()}
                  onChange={(value) => fileName.set(value)}
                  invalid={fileNameInvalid()}
                  disabled={submitting()}
                />
                {fileNameInvalid() ? (
                  <Text testID={id("filename-invalid")} class={`${META} text-status-error`}>{t("settings.plugins.validation.fileName")}</Text>
                ) : null}
              </View>
              <View class="gap-1.5">
                <Text class={LABEL}>{t("settings.plugins.page.field.content")}</Text>
                <View style={{ direction: "ltr" }}>
                  <Textarea
                    testID={id("content")}
                    value={content()}
                    onChange={(value) => content.set(value)}
                    accessibilityLabel={t("settings.plugins.page.field.content")}
                    resizeLabel={resizeLabel()}
                    class="font-mono md:text-[13.5px] md:leading-[20px] md:max-[1025px]:pointer-coarse:text-[16px] md:max-[1025px]:pointer-coarse:leading-[23px]"
                    outerClass={CONTENT_HEIGHT}
                    disabled={submitting()}
                  />
                </View>
              </View>
            </>
          )}
          <View class="gap-1.5">
            <Text class={LABEL}>{t("settings.plugins.page.field.scope")}</Text>
            <View class="flex-row items-center gap-4">
              {SCOPES.map((value) => {
                const selected = () => scope() === value;
                const label = () => t(`settings.plugins.scope.${value}`);
                return value === "project" && props.hasProjectScope === false ? null : (
                  <View
                    testID={id(`scope-${value}`)}
                    role="button"
                    accessibilityLabel={label()}
                    onPress={() => selectScope(value)}
                    disabled={submitting()}
                    class="flex-row items-center gap-2 py-1 text-start disabled:opacity-50"
                  >
                    <Radio
                      testID={id(`radio-${value}`)}
                      checked={selected()}
                      onChange={() => selectScope(value)}
                      disabled={submitting()}
                      class="disabled:opacity-100"
                      accessibilityLabel={label()}
                    />
                    <Text class={`${LABEL} font-normal ${selected() ? "text-foreground" : "text-oc-title-rest"}`}>{label()}</Text>
                  </View>
                );
              })}
            </View>
          </View>
        </Scroll>
        <DialogFooter class="shrink-0">
          <Button
            testID={id("cancel")}
            size="sm"
            variant="ghost"
            onPress={() => changeOpen(false)}
            disabled={submitting()}
            label={t("settings.plugins.dialog.add.action.cancel")}
          />
          <Button
            testID={id("submit")}
            size="sm"
            onPress={() => void submit()}
            disabled={submitDisabled()}
            accessibilityLabel={submitLabel()}
            class={submitting() ? "px-2" : undefined}
          >
            {submitting() ? <Icon name="loader-4" testID={id("loading")} class="size-4 animate-spin" /> : null}
            <Text>{submitLabel()}</Text>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
