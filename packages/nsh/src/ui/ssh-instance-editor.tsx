import { signal, Text, View, windowSize } from "nsh";
import type { JSX } from "nsh";

import type { DesktopSshPortForwardType } from "@/lib/desktopSsh";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./collapsible";
import { textDirection } from "./composer-context-model";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./dialog/dialog";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { NumberInput } from "./number-input/number-input";
import { ScrollableOverlay } from "./scrollable-overlay";
import { Select } from "./select";
import type { SelectOption } from "./select";
import { SettingsInfoHint } from "./settings-info-hint";
import { SETTINGS_NUMBER_INPUT_CLASS, SETTINGS_PAGE_TITLE_CLASS, SETTINGS_SECTION_TITLE_CLASS, SettingsSection } from "./settings-section";
import { Spinner } from "./spinner";
import { Switch } from "./switch";

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const MICRO = "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const LABEL = "text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground";

type PortField = { value?: number; min: number; max: number; emptyLabel?: string; set: (value: number) => void; clear?: () => void };
export type SshItem = { id: string; label: string; hint?: string; warning?: string; error?: string } & (
  | { kind: "text"; value: string; placeholder?: string; masked?: boolean; wide?: boolean; set: (value: string) => void }
  | ({ kind: "number"; shuffle?: { label: string; press: () => void } } & PortField)
  | { kind: "endpoint"; host: string; hostPlaceholder?: string; setHost: (value: string) => void; port: PortField }
  | { kind: "select"; value: string; choices: SelectOption[]; minWidth?: string; set: (value: string) => void }
  | { kind: "switch"; value: boolean; set: (value: boolean) => void }
);
export type SshGroup = { id: string; title: string; info?: string; fields: readonly SshItem[]; preview?: { caption: string; text: string } };
export type SshForward = {
  id: string;
  title: string;
  typeLabel: string;
  type: DesktopSshPortForwardType;
  enabled: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  setEnabled: (enabled: boolean) => void;
  remove: () => void;
  fields: readonly SshItem[];
  local: string;
  remote: string;
  openLocal?: () => void;
};
export type SshEditorData = {
  title: string;
  state: string;
  phase?: string;
  tone: "idle" | "success" | "error" | "warning";
  reconnectLabel?: string;
  localUrl?: string;
  primaryLabel: string;
  primaryDisabled: boolean;
  canDisconnect: boolean;
  onPrimary: () => void;
  retryLabel: string;
  retryDisabled: boolean;
  retrySpinning?: boolean;
  onRetry: () => void;
  error?: { detail: string; hint?: string; remedy?: { label: string; press: () => void } };
  onRemove: () => void;
  summary: SshGroup;
  general?: readonly SshItem[];
  advanced: readonly SshGroup[];
  advancedOpen?: boolean;
  onAdvancedOpenChange?: (open: boolean) => void;
  forwards?: readonly SshForward[];
  onAddForward?: () => void;
  saving: boolean;
  dirty: boolean;
  onSave: () => void;
  saveError?: string;
  copyLocalUrl?: () => void;
  openLocalUrl?: () => void;
  logs?: { open: boolean; loading: boolean; error?: string; lines: readonly string[]; onOpen: (open: boolean) => void; copy: () => void; clear: () => void };
};

type Kind<K extends SshItem["kind"]> = Extract<SshItem, { kind: K }>;
const ofKind = <K extends SshItem["kind"]>(field: SshItem, kind: K): Kind<K> | null =>
  // SAFETY: the comparison above the cast is the union's own discriminant.
  field.kind === kind ? field as Kind<K> : null;

function PortInput(props: { port: PortField; label: string; testID?: string }) {
  return (
    <NumberInput
      testID={props.testID}
      label={props.label}
      value={props.port.value}
      min={props.port.min}
      max={props.port.max}
      step={1}
      inputClass={`${SETTINGS_NUMBER_INPUT_CLASS} tabular-nums`}
      emptyLabel={props.port.emptyLabel}
      onClear={props.port.clear ? () => props.port.clear?.() : undefined}
      onValueChange={(value) => props.port.set(value)}
    />
  );
}

function SshField(props: { field: SshItem; testID?: string }) {
  return (
    <View class="py-1.5">
      <View class="flex-col gap-1.5 md:flex-row md:items-center md:gap-8">
        <View class="w-56 shrink-0 flex-row items-center gap-1">
          <Text class={`${LABEL} min-w-0 shrink`}>{props.field.label}</Text>
          <If when={props.field.hint}><SettingsInfoHint>{props.field.hint}</SettingsInfoHint></If>
        </View>
        <View class="min-w-0 md:flex-1">
          <If when={ofKind(props.field, "text")}>
            {(field) => (
              <View class={field().wide ? "md:max-w-xl" : "md:max-w-sm"}>
                <Input testID={props.testID} size="compact" masked={field().masked} invalid={field().error !== undefined} label={field().label} value={field().value} placeholder={field().placeholder} onChange={(value) => field().set(value)} />
              </View>
            )}
          </If>
          <If when={ofKind(props.field, "number")}>
            {(field) => (
              <View class="flex-row items-center gap-2">
                <PortInput testID={props.testID} label={field().label} port={field()} />
                <If when={field().shuffle}>
                  {(shuffle) => (
                    <Button testID={props.testID ? `${props.testID}-shuffle` : undefined} size="xs" variant="outline" class="h-7 w-7 px-0" accessibilityLabel={shuffle().label} onPress={() => shuffle().press()}>
                      <Icon name="shuffle" class="size-4" />
                    </Button>
                  )}
                </If>
              </View>
            )}
          </If>
          <If when={ofKind(props.field, "endpoint")}>
            {(field) => (
              <View class="flex-row items-center gap-1.5">
                <Input testID={props.testID ? `${props.testID}-host` : undefined} size="compact" class="w-32" label={field().label} value={field().host} placeholder={field().hostPlaceholder} onChange={(value) => field().setHost(value)} />
                <Text class="text-muted-foreground">:</Text>
                <PortInput testID={props.testID ? `${props.testID}-port` : undefined} label={field().label} port={field().port} />
              </View>
            )}
          </If>
          <If when={ofKind(props.field, "select")}>
            {(field) => (
              <View class="self-start">
                <Select testID={props.testID} triggerClass={field().minWidth ?? "min-w-[140px]"} label={field().label} value={field().value} options={field().choices} onValueChange={(value) => field().set(value)} />
              </View>
            )}
          </If>
          <If when={ofKind(props.field, "switch")}>
            {(field) => <Switch testID={props.testID} label={field().label} checked={field().value} onChange={(value) => field().set(value)} />}
          </If>
        </View>
      </View>
      <If when={props.field.warning}><Text class={`${MICRO} mt-2 text-status-warning md:ps-[256px]`}>{props.field.warning}</Text></If>
      <If when={props.field.error}><Text class={`${MICRO} mt-2 text-status-error md:ps-[256px]`}>{props.field.error}</Text></If>
    </View>
  );
}

function SshFields(props: { fields: readonly SshItem[]; testID?: string }) {
  return (
    <Each of={props.fields} key={(field) => field.id}>
      {(field) => <SshField field={field()} testID={props.testID ? `${props.testID}-${field().id}` : undefined} />}
    </Each>
  );
}

function SshSettingsGroup(props: { group: SshGroup; testID?: string }) {
  return (
    <SettingsSection title={props.group.title} info={props.group.info} contentClass="gap-3">
      <SshFields fields={props.group.fields} testID={props.testID} />
      <If when={props.group.preview}>
        {(preview) => (
          <View class="gap-1 pt-1">
            <Text class={`${MICRO} text-muted-foreground`}>{preview().caption}</Text>
            <Text class={`${MICRO} font-mono text-foreground/80`} style={{ direction: "ltr" }}>{preview().text}</Text>
          </View>
        )}
      </If>
    </SettingsSection>
  );
}

function ForwardEnd(props: { icon: "computer" | "server"; endpoint: string; note: string }) {
  return (
    <>
      <Icon name={props.icon} class="size-3.5" />
      <Text class={`${MICRO} font-mono text-foreground`}>{props.endpoint}</Text>
      <Text class={`${MICRO} text-muted-foreground`}>{props.note}</Text>
    </>
  );
}

function ForwardRoute(props: { forward: SshForward }) {
  const local = () => <ForwardEnd icon="computer" endpoint={props.forward.local} note={t(props.forward.type === "dynamic" ? "settings.remoteInstances.page.preview.localSocks5" : "settings.remoteInstances.page.preview.local")} />;
  const remote = () => <ForwardEnd icon="server" endpoint={props.forward.remote} note={t("settings.remoteInstances.page.preview.remote")} />;
  return (
    <View class="flex-row flex-wrap items-center gap-1 text-muted-foreground">
      {props.forward.type === "remote" ? remote() : local()}
      <If when={props.forward.type !== "dynamic"}>
        <Icon name="arrow-right" class="size-3.5" />
        {props.forward.type === "remote" ? local() : remote()}
      </If>
    </View>
  );
}

function ForwardRow(props: { forward: SshForward; testID?: string }) {
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  return (
    <Collapsible open={props.forward.open} onOpenChange={(open) => props.forward.onOpenChange(open)} class="border-t border-surface-subtle py-2 first:border-t-0">
      <View class="flex-row items-center justify-between gap-2">
        <CollapsibleTrigger testID={part("toggle")} class="w-auto min-w-0 shrink justify-start gap-2">
          <Icon name={props.forward.open ? "arrow-up-s" : "arrow-down-s"} class="size-4 text-muted-foreground" />
          <Text class={`${LABEL} min-w-0 shrink truncate`}>{props.forward.title}</Text>
          <Text class={`${MICRO} shrink-0 text-muted-foreground`}>{props.forward.typeLabel}</Text>
        </CollapsibleTrigger>
        <View class="flex-row items-center gap-2">
          <Switch testID={part("enabled")} label={t("settings.remoteInstances.page.actions.enableForwardAria")} checked={props.forward.enabled} onChange={(enabled) => props.forward.setEnabled(enabled)} />
          <Button testID={part("remove")} size="xs" variant="ghost" class="h-6 w-6 px-0 text-status-error hover:text-status-error" accessibilityLabel={t("settings.remoteInstances.sidebar.actions.remove")} onPress={() => props.forward.remove()}>
            <Icon name="delete-bin" class="size-4" />
          </Button>
        </View>
      </View>
      <CollapsibleContent class="pt-2 pb-2">
        <SshFields fields={props.forward.fields} testID={props.testID} />
        <View class="mt-2 flex-row flex-wrap items-center justify-between gap-2 rounded-md bg-surface-subtle p-2">
          <ForwardRoute forward={props.forward} />
          <If when={props.forward.openLocal}>
            <Button testID={part("open")} size="xs" variant="outline" class="font-normal" onPress={() => props.forward.openLocal?.()}>
              <Icon name="external-link" class="size-4" />
              <Text>{t("settings.remoteInstances.page.actions.openLocal")}</Text>
            </Button>
          </If>
        </View>
      </CollapsibleContent>
    </Collapsible>
  );
}

const DOT = { idle: "bg-muted-foreground/40", warning: "bg-status-warning", success: "bg-status-success", error: "bg-status-error" };

export function SshInstanceEditor(props: { model: SshEditorData; close: () => void; testID?: string; confirmation?: JSX.Element }) {
  const ownExpanded = signal(false);
  const expanded = () => props.model.advancedOpen ?? ownExpanded();
  const expand = (open: boolean) => {
    ownExpanded.set(open);
    props.model.onAdvancedOpenChange?.(open);
  };
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  return (
    <Dialog open onOpenChange={(open) => { if (!open) props.close(); }}>
      <DialogContent ownScroll testID={props.testID} accessibilityLabel={props.model.title} class={`sm:max-w-4xl max-h-[${Math.round(windowSize().height * 0.9)}px]`}>
        <ScrollableOverlay outerClass="min-h-0 shrink" disableHorizontal>
          <View class="gap-4">
            <View class="mb-6 gap-1 px-1">
              <DialogTitle class="min-w-0" textClass={`${SETTINGS_PAGE_TITLE_CLASS} truncate`}>{props.model.title}</DialogTitle>
              <View class={`flex-row flex-wrap items-center gap-2 ${META} text-muted-foreground`}>
                <View class={`size-1.5 shrink-0 rounded-full ${DOT[props.model.tone]}`} />
                <Text class="text-foreground">{props.model.state}</Text>
                <If when={props.model.phase}><Text>{props.model.phase}</Text></If>
                <If when={props.model.localUrl}><Text class="font-mono text-foreground/80">{props.model.localUrl}</Text></If>
                <If when={props.model.reconnectLabel}><Text>{props.model.reconnectLabel}</Text></If>
              </View>
            </View>
            <SettingsSection title={t("settings.remoteInstances.page.section.actions")} info={t("settings.remoteInstances.page.section.actionsDescription")} contentClass="gap-3">
              <View class="flex-row flex-wrap items-center gap-2">
                <Button testID={part("connect")} size="xs" variant={props.model.canDisconnect ? "outline" : "default"} class="font-normal" disabled={props.model.primaryDisabled} onPress={() => props.model.onPrimary()}>
                  <Icon name={props.model.canDisconnect ? "stop" : "plug-2"} class="size-4" />
                  <Text>{props.model.primaryLabel}</Text>
                </Button>
                <Button testID={part("retry")} size="xs" variant="ghost" class="font-normal text-foreground/80 hover:bg-transparent hover:text-foreground" disabled={props.model.retryDisabled} onPress={() => props.model.onRetry()}>
                  <If when={props.model.retrySpinning} else={<Icon name="refresh" class="size-4" />}><Spinner /></If>
                  <Text>{props.model.retryLabel}</Text>
                </Button>
                <If when={props.model.logs !== undefined}>
                  <Button testID={part("logs")} size="xs" variant="ghost" class="font-normal text-foreground/80 hover:bg-transparent hover:text-foreground" onPress={() => props.model.logs?.onOpen(true)}>
                    <Icon name="terminal-window" class="size-4" />
                    <Text>{t("settings.remoteInstances.page.actions.logs")}</Text>
                  </Button>
                </If>
                <Button testID={part("remove")} size="xs" variant="ghost" class="font-normal text-status-error/80 hover:bg-transparent hover:text-status-error" onPress={() => props.model.onRemove()}>
                  <Icon name="delete-bin" class="size-4" />
                  <Text>{t("settings.remoteInstances.sidebar.actions.remove")}</Text>
                </Button>
              </View>
              <If when={props.model.error}>
                {(error) => (
                  <View class="gap-2 rounded-md bg-status-error-background p-3">
                    <Text class={`${META} text-status-error`} style={{ direction: textDirection(error().detail) }}>{error().detail}</Text>
                    <If when={error().hint}><Text class={`${MICRO} text-muted-foreground`}>{error().hint}</Text></If>
                    <If when={error().remedy}>
                      {(remedy) => <View class="self-start"><Button testID={part("remedy")} variant="outline" size="xs" class="font-normal" onPress={() => remedy().press()}><Text>{remedy().label}</Text></Button></View>}
                    </If>
                  </View>
                )}
              </If>
              <If when={props.model.localUrl}>
                <View class="flex-row flex-wrap items-center gap-2">
                  <Text class={`${META} text-muted-foreground`}>{t("settings.remoteInstances.page.status.currentLocalUrl")}</Text>
                  <Text class={`${META} font-mono text-foreground/90`} style={{ direction: "ltr" }}>{props.model.localUrl}</Text>
                </View>
              </If>
            </SettingsSection>
            <SshSettingsGroup group={props.model.summary} testID={part(props.model.summary.id)} />
            <Collapsible open={expanded()} onOpenChange={expand}>
              <CollapsibleTrigger testID={part("advanced")} class="mt-6 w-auto justify-start gap-1.5">
                <Text class={SETTINGS_SECTION_TITLE_CLASS}>{t("settings.remoteInstances.page.section.advanced")}</Text>
                <Icon name={expanded() ? "arrow-up-s" : "arrow-down-s"} class="size-4 text-muted-foreground" />
              </CollapsibleTrigger>
              <CollapsibleContent>
                <Text class={`${MICRO} px-2 pb-2 text-muted-foreground`}>{t("settings.remoteInstances.page.section.advancedHint")}</Text>
                <View class="px-2"><SshFields fields={props.model.general ?? []} testID={part("general")} /></View>
                <Each of={props.model.advanced} key={(group) => group.id}>
                  {(group) => <SshSettingsGroup group={group()} testID={part(group().id)} />}
                </Each>
                <If when={props.model.forwards}>
                  {(forwards) => (
                    <SettingsSection title={t("settings.remoteInstances.page.section.portForwards")} info={t("settings.remoteInstances.page.section.portForwardsDescription")} contentClass="gap-2">
                      <If when={forwards().length === 0}>
                        <Text class={`${MICRO} text-muted-foreground`}>{t("settings.remoteInstances.page.empty.noExtraForwards")}</Text>
                      </If>
                      <Each of={forwards()} key={(forward) => forward.id}>
                        {(forward) => <ForwardRow forward={forward()} testID={part(forward().id)} />}
                      </Each>
                      <View class="mt-1 self-start">
                        <Button testID={part("add-forward")} size="xs" variant="outline" class="font-normal" onPress={() => props.model.onAddForward?.()}>
                          <Icon name="add" class="size-4" />
                          <Text>{t("settings.remoteInstances.page.actions.addForward")}</Text>
                        </Button>
                      </View>
                    </SettingsSection>
                  )}
                </If>
              </CollapsibleContent>
            </Collapsible>
            <View class="mt-8 flex-row flex-wrap items-center gap-2 border-t border-interactive-border pt-3">
              <Button testID={part("save")} size="xs" class="font-normal" disabled={!props.model.dirty || props.model.saving} onPress={() => props.model.onSave()}><Text>{t("settings.common.actions.saveChanges")}</Text></Button>
              <If when={Boolean(props.model.localUrl && props.model.copyLocalUrl)}>
                <Button testID={part("copy-url")} size="xs" variant="outline" class="font-normal" onPress={() => props.model.copyLocalUrl?.()}><Icon name="file-copy" class="size-4" /><Text>{t("settings.remoteInstances.page.actions.copyLocalUrl")}</Text></Button>
              </If>
              <If when={Boolean(props.model.localUrl && props.model.openLocalUrl)}>
                <Button testID={part("open-url")} size="xs" variant="outline" class="font-normal" onPress={() => props.model.openLocalUrl?.()}><Icon name="external-link" class="size-4" /><Text>{t("settings.remoteInstances.page.actions.open")}</Text></Button>
              </If>
              <If when={props.model.saveError}><Text testID={part("error")} class={`${META} ms-auto text-status-error`}>{props.model.saveError}</Text></If>
            </View>
          </View>
        </ScrollableOverlay>
        {props.confirmation}
        <If when={props.model.logs}>{(logs) => <Logs model={logs()} title={props.model.title} testID={part("log-dialog")} />}</If>
      </DialogContent>
    </Dialog>
  );
}

function Logs(props: { model: NonNullable<SshEditorData["logs"]>; title: string; testID?: string }) {
  const text = () => props.model.lines.join("\n");
  return (
    <Dialog open={props.model.open} onOpenChange={(open) => props.model.onOpen(open)}>
      <DialogContent testID={props.testID} class="sm:max-w-2xl">
        <DialogHeader><DialogTitle>{t("settings.remoteInstances.page.logsDialog.title")}</DialogTitle><DialogDescription>{props.title}</DialogDescription></DialogHeader>
        <View class="flex-row justify-end gap-2">
          <Button size="xs" variant="outline" class="font-normal" disabled={props.model.loading || !text().trim()} onPress={() => props.model.copy()}><Icon name="file-copy" class="size-4" /><Text>{t("settings.common.actions.copyAll")}</Text></Button>
          <Button size="xs" variant="outline" class="font-normal" disabled={props.model.loading} onPress={() => props.model.clear()}><Icon name="delete-bin" class="size-4" /><Text>{t("settings.common.actions.clear")}</Text></Button>
        </View>
        {props.model.loading ? <Text class={`${META} text-muted-foreground`}>{t("settings.remoteInstances.page.logsDialog.loading")}</Text>
          : props.model.error ? <Text class={`${META} text-status-error`}>{props.model.error}</Text>
            : <ScrollableOverlay outerClass={`max-h-[${Math.round(windowSize().height * 0.55)}px] bg-tile-inset rounded-md`} class="p-3" disableHorizontal><Text class={`${MICRO} whitespace-pre-wrap text-foreground`}>{text() || t("settings.remoteInstances.page.logsDialog.empty")}</Text></ScrollableOverlay>}
      </DialogContent>
    </Dialog>
  );
}
