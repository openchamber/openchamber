import { cleanup, signal, Text, View } from "nsh";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Input } from "./input/input";
import { MachineModelFields } from "./machine-model-fields";
import { MachineProviderEndpoint } from "./machine-provider-endpoint";
import { changedModelFields, machineProviderLabelsSchema } from "./machine-provider-labels.fields";
import type { Fields, MachineProviderLabelsDraft } from "./machine-provider-labels.fields";
import { SettingsSection, SettingsStackedField } from "./settings-section";

export type RuntimeFetchInit = {
  directory: string;
  signal: AbortSignal;
  method?: "POST";
  headers?: Record<string, string>;
  body?: string;
  cache?: "no-store";
};

export type MachineProviderLabelsProps = {
  directory: string;
  providerId: string;
  onSaved: () => void;
  onCancel: () => void;
  runtimeFetch?: (path: string, init: RuntimeFetchInit) => Promise<Response>;
  testID?: string;
};

type AddedRow = { row: string; id: string; name: string };

let rowCounter = 0;
const nextRowKey = () => `row-${++rowCounter}`;

export function MachineProviderLabels(props: MachineProviderLabelsProps) {
  const draft = signal<MachineProviderLabelsDraft | null>(null);
  let initial: MachineProviderLabelsDraft | null = null;
  const added = signal<AddedRow[]>([]);
  const removed = signal<ReadonlySet<string>>(new Set());
  const headerName = signal("");
  const headerValue = signal("");
  const busy = signal(false);
  const failed = signal(false);
  const controller = new AbortController();
  cleanup(() => controller.abort());
  const fetcher = props.runtimeFetch
    ?? ((path: string, init: RuntimeFetchInit) => fetch(path, { signal: init.signal, method: init.method, headers: init.headers, body: init.body, cache: init.cache }));
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);

  void fetcher(`/api/provider/${encodeURIComponent(props.providerId)}/labels/machine`, { directory: props.directory, signal: controller.signal, cache: "no-store" })
    .then(async (response) => {
      if (!response.ok) throw new Error(String(response.status));
      const value = machineProviderLabelsSchema.parse(await response.json());
      if (!controller.signal.aborted) {
        initial = value;
        draft.set(value);
      }
    })
    .catch(() => {
      if (!controller.signal.aborted) failed.set(true);
    });

  const enabledCount = () => (draft()?.models.filter((model) => model.enabled && !removed().has(model.id)).length ?? 0) + added().length;
  const complete = () => {
    const current = draft();
    if (!current || !current.name) return false;
    if (current.models.some((model) => !removed().has(model.id) && !model.name)) return false;
    if (added().some((row) => !row.id || !row.name)) return false;
    return Boolean(headerName()) === Boolean(headerValue()) || !current.supportsHeader;
  };
  const canSave = () => {
    const current = draft();
    return Boolean(current) && current?.writable !== false && !busy() && !(removed().size > 0 && enabledCount() === 0);
  };

  const save = async () => {
    const current = draft();
    const original = initial;
    if (!current || !original || busy() || controller.signal.aborted || !complete()) return;
    busy.set(true);
    failed.set(false);
    try {
      const originalNames = new Map(original.models.map(({ id, name }) => [id, name]));
      const gone = removed();
      const result = await fetcher(headerName() ? "/api/provider/edit-connection/machine" : "/api/provider/edit/machine", {
        directory: props.directory,
        signal: controller.signal,
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          providerID: props.providerId,
          version: original.version,
          name: current.name === original.name ? undefined : current.name,
          models: current.models.filter(({ id, name }) => !gone.has(id) && name !== originalNames.get(id)).map(({ id, name }) => ({ id, name })),
          add: added().map(({ id, name }) => ({ id, name })),
          remove: [...gone],
          header: headerName() ? { name: headerName(), value: headerValue() } : undefined,
          metadata: current.metadata && Object.entries(current.metadata).flatMap(([id, row]) => {
            if (gone.has(id)) return [];
            const fields = changedModelFields(row, original.metadata?.[id]);
            return Object.keys(fields).length ? [{ id, fields }] : [];
          }),
          limits: current.limits && Object.entries(current.limits).flatMap(([id, value]) => {
            if (gone.has(id)) return [];
            const before = original.limits?.[id];
            if (value.context === before?.context && value.output === before?.output) return [];
            return [{
              id,
              context: value.context === before?.context ? undefined : value.context ?? null,
              output: value.output === before?.output ? undefined : value.output ?? null,
            }];
          }),
        }),
      });
      if (!result.ok) throw new Error(String(result.status));
      if (!controller.signal.aborted) props.onSaved();
    } catch {
      if (!controller.signal.aborted) failed.set(true);
    } finally {
      if (!controller.signal.aborted) busy.set(false);
    }
  };

  const setModelName = (id: string, name: string) => {
    const current = draft();
    if (current) draft.set({ ...current, models: current.models.map((row) => (row.id === id ? { ...row, name } : row)) });
  };
  const setLimit = (id: string, field: "context" | "output", text: string) => {
    const current = draft();
    if (!current) return;
    const saved = current.limits?.[id];
    const value = text.trim() === "" ? undefined : Number(text);
    draft.set({ ...current, limits: { ...current.limits, [id]: { ...saved, [field]: Number.isFinite(value) ? value : undefined } } });
  };
  const setMetadata = (id: string, value: Fields) => {
    const current = draft();
    if (current) draft.set({ ...current, metadata: { ...current.metadata, [id]: value } });
  };
  const toggleRemoved = (id: string) => {
    const next = new Set(removed());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    removed.set(next);
  };

  return (
    <SettingsSection title={t("settings.providers.page.custom.editTitle")}>
      {draft()?.supportsEndpoint ? (
        <MachineProviderEndpoint directory={props.directory} providerId={props.providerId} version={draft()?.version ?? ""} onSaved={props.onSaved} />
      ) : null}
      <View testID={props.testID} class="gap-3">
        {draft() ? (
          <>
            {draft()?.path ? (
              <Text class="text-[12.5px] leading-[18px] text-muted-foreground">{t("settings.providers.page.configuredIn", { sources: draft()?.path ?? "" })}</Text>
            ) : null}
            <SettingsStackedField label={t("settings.providers.page.custom.field.name.label")}>
              <Input
                testID={part("name")}
                disabled={busy()}
                label={t("settings.providers.page.custom.field.name.label")}
                value={draft()?.name ?? ""}
                invalid={!draft()?.name}
                onChange={(name) => {
                  const current = draft();
                  if (current) draft.set({ ...current, name });
                }}
              />
            </SettingsStackedField>
            {draft()?.supportsHeader ? (
              <>
                <SettingsStackedField label={t("settings.providers.page.custom.headers.keyLabel")}>
                  <Input testID={part("header-name")} label={t("settings.providers.page.custom.headers.keyLabel")} value={headerName()} disabled={busy()} onChange={(value) => headerName.set(value)} />
                </SettingsStackedField>
                <SettingsStackedField label={t("settings.providers.page.custom.headers.valueLabel")}>
                  <Input testID={part("header-value")} label={t("settings.providers.page.custom.headers.valueLabel")} value={headerValue()} disabled={busy()} onChange={(value) => headerValue.set(value)} />
                </SettingsStackedField>
              </>
            ) : null}
            {draft()?.models.map(({ id, name, removable }) => (
              <SettingsStackedField label={id}>
                <Input testID={part(`model-${id}`)} disabled={busy() || removed().has(id)} label={id} value={name} onChange={(value) => setModelName(id, value)} />
                {draft()?.limits
                  ? (["context", "output"] as const).map((field) => {
                    const text = t(field === "context" ? "settings.providers.page.custom.models.contextWindow" : "settings.providers.page.custom.models.maxOutputTokens");
                    const saved = draft()?.limits?.[id]?.[field];
                    return (
                      <SettingsStackedField label={text}>
                        <Input
                          testID={part(`model-${id}-${field}`)}
                          label={`${id}: ${text}`}
                          disabled={busy() || removed().has(id) || draft()?.writable === false}
                          value={saved === undefined ? "" : String(saved)}
                          onChange={(value) => setLimit(id, field, value)}
                        />
                      </SettingsStackedField>
                    );
                  })
                  : null}
                {removable ? (
                  <Button
                    testID={part(`model-${id}-remove`)}
                    size="xs"
                    variant="ghost"
                    disabled={busy() || (!removed().has(id) && enabledCount() <= 1)}
                    onPress={() => toggleRemoved(id)}
                    label={t(removed().has(id) ? "projectEditDialog.actions.undoRemove" : "settings.providers.page.custom.models.remove")}
                  />
                ) : null}
                {(() => {
                  const fields = draft()?.metadata?.[id];
                  return fields ? (
                    <View class={busy() || removed().has(id) || draft()?.writable === false ? "pointer-events-none opacity-50" : ""}>
                      <MachineModelFields value={fields} onChange={(value: Fields) => setMetadata(id, value)} />
                    </View>
                  ) : null;
                })()}
              </SettingsStackedField>
            ))}
            {added().map((item) => (
              <View class="gap-2">
                {(["id", "name"] as const).map((field) => {
                  const text = t(field === "id" ? "settings.providers.page.custom.models.idLabel" : "settings.providers.page.custom.models.nameLabel");
                  return (
                    <SettingsStackedField label={text}>
                      <Input
                        testID={part(`added-${item.row}-${field}`)}
                        disabled={busy()}
                        label={text}
                        value={item[field]}
                        onChange={(value) => added.set(added().map((row) => (row.row === item.row ? { ...row, [field]: value } : row)))}
                      />
                    </SettingsStackedField>
                  );
                })}
                <Button
                  size="xs"
                  variant="ghost"
                  disabled={busy()}
                  onPress={() => added.set(added().filter((row) => row.row !== item.row))}
                  label={t("settings.providers.page.custom.models.remove")}
                />
              </View>
            ))}
            <Button
              testID={part("add-model")}
              size="xs"
              variant="outline"
              disabled={busy()}
              onPress={() => added.set([...added(), { row: nextRowKey(), id: "", name: "" }])}
              label={t("settings.providers.page.custom.models.add")}
            />
          </>
        ) : null}
        {failed() ? (
          <Text testID={part("failed")} accessibilityLiveRegion="assertive" class="text-[16px] leading-[24px]">
            {t(draft() ? "settings.providers.page.toast.customProviderSaveFailed" : "settings.providers.page.toast.providerSourcesLoadFailed")}
          </Text>
        ) : null}
        <View class="flex-row gap-2">
          <Button testID={part("save")} disabled={!canSave()} size="xs" onPress={() => void save()} label={t("settings.providers.page.custom.actions.save")} />
          <Button testID={part("cancel")} disabled={busy()} variant="outline" size="xs" onPress={props.onCancel} label={t("settings.common.actions.cancel")} />
        </View>
      </View>
    </SettingsSection>
  );
}
