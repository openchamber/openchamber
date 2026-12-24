import { signal, Text, View } from "nsh";

import type { AddMachineRequest, Machine } from "@/lib/locations/nodes-api";
import { captureRuntimeInstance } from "@/lib/runtime-switch";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogRootContext, DialogTitle } from "./dialog/dialog";
import { Input } from "./input/input";
import { SettingsCheckboxRow, SettingsChipGroup, SettingsStackedField } from "./settings-section";
import { SettingsStackedPanels } from "./settings-stacked-panels";
import { Spinner } from "./spinner";
import { Textarea } from "./textarea";

type Method = AddMachineRequest["method"];
const METHODS: Method[] = ["pairing", "password", "ssh"];

const METHOD_LABEL_KEY = {
  pairing: "settings.machines.add.pairing",
  password: "settings.machines.add.password",
  ssh: "settings.machines.add.ssh",
} as const satisfies Record<Method, string>;

const LIMITS = { link: 16_384, url: 2_000, password: 1_000, destination: 300, command: 300 };

const META = "text-[12.5px] leading-[18px]";

export type MachineErrorText = { text: string; diagnostic?: string };

export type AddMachineDialogProps = {
  onClose: () => void;
  onAdded: (machine: Machine, updated: boolean, installed: boolean) => void;
  addMachine?: (request: AddMachineRequest) => Promise<{ node: Machine; updated: boolean }>;
  errorText?: (error: Error) => MachineErrorText;
  testID?: string;
};

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

export function AddMachineDialog(props: AddMachineDialogProps) {
  const overDialog = DialogRootContext() !== null;
  const method = signal<Method>("pairing");
  const install = signal(false);
  const adding = signal(false);
  const failure = signal<{ error: Error } | null>(null);
  const fields = {
    link: signal(""),
    url: signal(""),
    password: signal(""),
    destination: signal(""),
    port: signal("3000"),
    command: signal(""),
  };

  const failureText = (): MachineErrorText | null => {
    const current = failure();
    if (!current) return null;
    return props.errorText?.(current.error) ?? { text: t("settings.machines.requestFailed") };
  };

  const request = (): AddMachineRequest | null => {
    switch (method()) {
      case "pairing":
        return fields.link() ? { method: "pairing", link: fields.link() } : null;
      case "password":
        return fields.url() ? { method: "password", url: fields.url(), password: fields.password() } : null;
      case "ssh": {
        const destination = fields.destination();
        const port = Number(fields.port());
        if (!destination || !Number.isInteger(port) || port < 1 || port > 65_535) return null;
        return install() ? { method: "ssh", destination, port, install: true } : { method: "ssh", destination, port, command: fields.command() };
      }
    }
  };

  const submit = async () => {
    if (adding()) return;
    const next = request();
    if (!next || !props.addMachine) return;
    const isCurrentRuntime = captureRuntimeInstance();
    adding.set(true);
    failure.set(null);
    try {
      const { node, updated } = await props.addMachine(next);
      if (isCurrentRuntime()) props.onAdded(node, updated, next.method === "ssh" && next.install === true);
    } catch (error) {
      failure.set({ error: error instanceof Error ? error : new Error(String(error)) });
    } finally {
      adding.set(false);
    }
  };

  const limited = (field: keyof typeof LIMITS) => (value: string) => fields[field].set(value.slice(0, LIMITS[field]));

  const hint = (text: string) => <Text class={`text-muted-foreground ${META}`}>{text}</Text>;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !adding()) props.onClose();
      }}
    >
      <DialogContent testID={props.testID} backdropTestID={part(props.testID, "backdrop")} class="sm:max-w-lg" showCloseButton={!adding()} closeOnEscape={!adding()} closeOnBackdropPress={!overDialog && !adding()}>
        <DialogHeader>
          <DialogTitle>{t("settings.machines.add.title")}</DialogTitle>
          <DialogDescription class="hidden">{t("settings.machines.description")}</DialogDescription>
        </DialogHeader>
        <View class="gap-4">
          <SettingsChipGroup
            testID={part(props.testID, "method")}
            value={method()}
            accessibilityLabel={t("settings.machines.add.method")}
            options={METHODS.map((value) => ({ value, label: t(METHOD_LABEL_KEY[value]), disabled: adding() }))}
            onChange={(value: Method) => {
              if (value === method()) return;
              install.set(false);
              method.set(value);
              failure.set(null);
            }}
          />
          <View class="min-w-0">
            <SettingsStackedPanels
              active={method()}
              panels={[
                ["pairing", (
                  <View class="gap-4">
                    {hint(t("settings.machines.devices.pairingHelp"))}
                    <SettingsStackedField controlClass="max-w-none" label={t("settings.machines.add.pairing")}>
                      <Textarea
                        testID={part(props.testID, "link")}
                        value={fields.link()}
                        onChange={limited("link")}
                        accessibilityLabel={t("settings.machines.add.pairing")}
                        disabled={adding()}
                      />
                    </SettingsStackedField>
                  </View>
                )],
                ["password", (
                  <View class="gap-4">
                    {hint(t("settings.machines.add.passwordHelp"))}
                    <SettingsStackedField controlClass="max-w-none" label={t("settings.machines.add.password")}>
                      <Input
                        testID={part(props.testID, "url")}
                        value={fields.url()}
                        onChange={limited("url")}
                        placeholder={t("settings.machines.add.urlPlaceholder")}
                        label={t("settings.machines.add.password")}
                        disabled={adding()}
                      />
                    </SettingsStackedField>
                    <SettingsStackedField controlClass="max-w-none" label={t("settings.machines.add.passwordLabel")}>
                      <Input
                        testID={part(props.testID, "password")}
                        value={fields.password()}
                        onChange={limited("password")}
                        label={t("settings.machines.add.passwordLabel")}
                        disabled={adding()}
                      />
                    </SettingsStackedField>
                  </View>
                )],
                ["ssh", (
                  <View class="gap-4">
                    {hint(t("settings.machines.add.sshInstallHelp"))}
                    <SettingsStackedField controlClass="max-w-none" label={t("settings.machines.add.destination")}>
                      <Input
                        testID={part(props.testID, "destination")}
                        value={fields.destination()}
                        onChange={limited("destination")}
                        placeholder={t("settings.machines.add.destinationPlaceholder")}
                        label={t("settings.machines.add.destination")}
                        disabled={adding()}
                      />
                    </SettingsStackedField>
                    <View class="flex-row gap-3">
                      <View class="w-28 shrink-0">
                        <SettingsStackedField label={t("settings.machines.add.port")} info={t("settings.machines.add.portInfo")}>
                          <Input
                            testID={part(props.testID, "port")}
                            value={fields.port()}
                            onChange={(value) => fields.port.set(value.replace(/[^0-9]/g, ""))}
                            label={t("settings.machines.add.port")}
                            disabled={adding()}
                          />
                        </SettingsStackedField>
                      </View>
                      <View class="min-w-0 flex-1">
                        <SettingsStackedField controlClass="max-w-none" label={t("settings.machines.add.command")} info={t("settings.machines.add.commandInfo")}>
                          <View style={{ direction: "ltr" }}>
                            <Input
                              testID={part(props.testID, "command")}
                              value={fields.command()}
                              onChange={limited("command")}
                              placeholder={t("settings.machines.add.commandPlaceholder")}
                              label={t("settings.machines.add.command")}
                              disabled={install() || adding()}
                            />
                          </View>
                        </SettingsStackedField>
                      </View>
                    </View>
                    <SettingsCheckboxRow
                      testID={part(props.testID, "install")}
                      checked={install()}
                      onChange={(value: boolean) => install.set(value)}
                      disabled={adding()}
                      label={t("settings.machines.add.sshInstall")}
                      ariaLabel={t("settings.machines.add.sshInstall")}
                      info={t("settings.machines.add.sshInstallInfo")}
                    />
                  </View>
                )],
              ]}
            />
          </View>
          <DialogFooter class="items-center">
            <View testID={part(props.testID, "status")} accessibilityLiveRegion="polite" class={`w-full min-w-0 text-destructive sm:flex-1 ${META}`}>
              {failureText() ? <Text class="text-start">{failureText()?.text}</Text> : null}
              {failureText()?.diagnostic ? (
                <Text class="whitespace-pre-wrap text-muted-foreground" style={{ writingDirection: "ltr" }}>{failureText()?.diagnostic}</Text>
              ) : null}
            </View>
            <Button testID={part(props.testID, "cancel")} variant="outline" onPress={props.onClose} disabled={adding()} label={t("settings.machines.cancel")} />
            <Button testID={part(props.testID, "submit")} disabled={adding()} onPress={() => void submit()}>
              {adding() ? <Spinner /> : null}
              <Text>{t("settings.machines.add.submit")}</Text>
            </Button>
          </DialogFooter>
        </View>
      </DialogContent>
    </Dialog>
  );
}
