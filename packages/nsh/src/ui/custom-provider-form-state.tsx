import { computed, effect, signal, Text, untracked } from "nsh";

import {
  createEmptyCustomProviderForm,
  EMPTY_CLIENT_CERTIFICATE,
  modelRowFromDiscovery,
  storedClientCertificateOf,
  validateCustomProvider,
  type ClientCertificateFields,
  type CustomProviderFormState,
  type DiscoveredModel,
  type FieldErrors,
  type HeaderFieldErrors,
  type ModelFieldErrors,
} from "@/components/sections/providers/custom-provider-form";
import { providerCreationAttempt } from "@/components/sections/providers/provider-creation-attempt";
import { nodeIdOfLocation } from "@/lib/locations/location";
import { useUIStore } from "@/stores/useUIStore";

import { t, translate } from "../lib/i18n";
import { select } from "../state/bind";
import type { ConnectableProvider } from "./canonical-provider-picker";
import type { CustomProviderFormProps } from "./custom-provider-form";
import { ERROR_CLASS, fetchProviderModels, hasClientCertificate, type ModelCapabilityList } from "./custom-provider-form-model";
import { createProviderModelList } from "./custom-provider-model-list";
import type { ModelTextField } from "./custom-provider-model-row";

export function createProviderForm(props: CustomProviderFormProps) {
  const isEdit = () => (props.mode ?? "create") === "edit";
  const busy = () => props.busy ?? false;
  const remote = () => props.remote ?? Boolean(nodeIdOfLocation(props.directory));
  const initial = untracked(() => props.initialValues);
  const form = signal<CustomProviderFormState>(initial ?? createEmptyCustomProviderForm());
  const { supportsDiscovery, discovery, hiddenBlankRow, setDiscovery, addRow, submittedForm } = createProviderModelList(props, form, (blankRow) => {
    if (blankRow) expandedRows.set(new Set([blankRow]));
    modelErrors.set([]);
  });
  const err = signal<FieldErrors>({});
  const modelErrors = signal<ModelFieldErrors[]>([]);
  const headerErrors = signal<HeaderFieldErrors[]>([]);
  const discovering = signal(false);
  const discoveryError = signal<string | null>(null);
  const discoveredModels = signal<DiscoveredModel[] | null>(null);
  const expandedRows = signal<ReadonlySet<string>>(new Set(initial ? [] : untracked(form).models.map((model) => model.row)));
  const certificateOpen = signal(hasClientCertificate(initial));
  let seededEditProviderId: string | null = null;
  const partID = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);

  const update = (next: (previous: CustomProviderFormState) => CustomProviderFormState) => form.set(next(untracked(form)));

  const unsupportedReference = () =>
    remote() && [form().apiKey, ...form().headers.flatMap(({ key, value }) => [key, value])].some((field) => /\{(?:env|file):/i.test(field));
  const logoProviderId = () => form().providerID.trim() || "custom";
  const savedId = () => form().providerID.trim();
  const pending = (id: string) => {
    if (props.isProviderCreationPending) return props.isProviderCreationPending(id);
    return Boolean(props.directory) && providerCreationAttempt(props.directory ?? "", id).pending();
  };
  const canOpenSaved = () => remote() && Boolean(props.directory) && props.existingProviderIDs.has(savedId()) && pending(savedId());
  const hasLogo = () => !remote() && (props.hasProviderLogo ? props.hasProviderLogo(logoProviderId()) : true);
  const customLogos = select(useUIStore, (state) => state.customProviderLogos);
  const storedLogo = () => !remote() && Boolean(customLogos()[logoProviderId()]);
  const pickedLogoFile = computed(() => {
    const logo = form().logo;
    return logo === null || logo === "removed" ? null : logo;
  });
  const pickedLogoUrl = signal<string | null>(null);
  effect(() => {
    const file = pickedLogoFile();
    const preview = props.logoPreviewUrl;
    if (!file || preview) {
      pickedLogoUrl.set(file && preview ? preview(file) : null);
      return;
    }
    const url = URL.createObjectURL(file);
    pickedLogoUrl.set(url);
    return () => URL.revokeObjectURL(url);
  });

  effect(() => {
    const values = props.initialValues;
    if (!values) return;
    const edit = isEdit();
    if (edit && seededEditProviderId === values.providerID) return;
    seededEditProviderId = edit ? values.providerID : null;
    untracked(() => {
      form.set(values);
      err.set({});
      modelErrors.set([]);
      headerErrors.set([]);
      expandedRows.set(new Set());
      certificateOpen.set(hasClientCertificate(values));
      discoveredModels.set(null);
    });
  });

  const canonicalOptions = (): ConnectableProvider[] => {
    const edited = form().providerID.trim();
    const listed = Array.isArray(props.catalogProviders) ? props.catalogProviders.filter((provider) => provider.id !== edited) : [];
    const saved = form().canonical;
    return saved && !listed.some((provider) => provider.id === saved) ? [{ id: saved, name: saved }, ...listed] : listed;
  };
  const canonicalNote = () => {
    const inherited = form().inheritedCanonical;
    if (inherited) {
      const catalog = props.catalogProviders;
      const name = (Array.isArray(catalog) && catalog.find((provider) => provider.id === inherited.provider)?.name) || inherited.provider;
      return t("settings.providers.page.custom.field.canonical.inherited", { provider: name, path: inherited.path });
    }
    return props.catalogProviders === "failed" ? t("settings.providers.page.custom.field.canonical.unavailable") : undefined;
  };

  const setField = (key: "providerID" | "name" | "baseURL" | "apiKey", value: string) => {
    update((previous) => ({ ...previous, [key]: value }));
    err.set({ ...untracked(err), [key]: undefined });
  };
  const setTls = (key: keyof ClientCertificateFields, value: string) => {
    update((previous) => ({ ...previous, tls: { ...(previous.tls ?? EMPTY_CLIENT_CERTIFICATE), [key]: value } }));
    err.set({ ...untracked(err), tlsCert: undefined, tlsKey: undefined });
  };
  const setModel = (index: number, key: ModelTextField, value: string) => {
    update((previous) => ({
      ...previous,
      models: previous.models.map((row, rowIndex) => (rowIndex === index ? { ...row, [key]: value, metadataSource: "manual" } : row)),
    }));
    const next = [...untracked(modelErrors)];
    next[index] = { ...(next[index] ?? {}), [key]: undefined };
    modelErrors.set(next);
  };
  const setHeader = (index: number, key: "key" | "value", value: string) => {
    update((previous) => ({ ...previous, headers: previous.headers.map((row, rowIndex) => (rowIndex === index ? { ...row, [key]: value } : row)) }));
    const next = [...untracked(headerErrors)];
    next[index] = { ...(next[index] ?? {}), [key]: undefined };
    headerErrors.set(next);
  };

  const discoverModels = async () => {
    discovering.set(true);
    discoveryError.set(null);
    const current = untracked(form);
    try {
      const headers = Object.fromEntries(
        current.headers.map((header) => [header.key.trim(), header.value.trim()] as const).filter(([key, value]) => key && value),
      );
      const models = await (props.discoverModels ?? fetchProviderModels)(
        {
          providerID: isEdit() ? current.providerID : undefined,
          baseURL: current.baseURL,
          apiKey: current.apiKey,
          headers,
          tls: storedClientCertificateOf(current.tls),
          enrich: true,
          metadataProviderID: current.providerID,
        },
        props.directory,
      );
      discoveredModels.set(models);
    } catch (error) {
      discoveryError.set(error instanceof Error && error.message ? error.message : t("settings.providers.page.custom.discovery.failed"));
    } finally {
      discovering.set(false);
    }
  };

  const addDiscoveredModels = (selected: DiscoveredModel[]) => {
    update((previous) => {
      const existing = new Set(previous.models.map((model) => model.id.trim()).filter(Boolean));
      const added = selected.filter((model) => !existing.has(model.id)).map(modelRowFromDiscovery);
      const kept = previous.models.filter((model) => model.id.trim() || model.name.trim());
      return { ...previous, models: [...kept, ...added] };
    });
    modelErrors.set([]);
    discoveredModels.set(null);
  };

  const toggleRow = (row: string) => {
    const next = new Set(untracked(expandedRows));
    if (next.has(row)) next.delete(row);
    else next.add(row);
    expandedRows.set(next);
  };

  const toggleCapability = (index: number, target: ModelCapabilityList, capability: string) => {
    update((previous) => ({
      ...previous,
      models: previous.models.map((model, rowIndex) => {
        if (rowIndex !== index) return model;
        const values = model[target];
        const next = values.includes(capability) ? values.filter((value) => value !== capability) : [...values, capability];
        const field = target === "inputCapabilities" ? "input" : "output";
        return { ...model, [target]: next, capabilitiesKnown: { ...model.capabilitiesKnown, [field]: true }, metadataSource: "manual" };
      }),
    }));
  };

  const submit = async () => {
    if (busy() || unsupportedReference()) return;
    const current = untracked(form);
    const editing = isEdit() || (remote() && props.directory && pending(current.providerID.trim()));
    const output = validateCustomProvider({
      form: submittedForm(),
      t: translate,
      existingProviderIDs: props.existingProviderIDs,
      disabledProviders: props.disabledProviders ?? [],
      editingProviderID: editing ? current.providerID.trim() : undefined,
      allowExistingAuth: isEdit() && (props.allowExistingAuth ?? false),
    });
    err.set(output.err);
    modelErrors.set(output.models);
    headerErrors.set(output.headers);
    if (output.err.tlsCert || output.err.tlsKey) certificateOpen.set(true);
    const rowsWithErrors = current.models.filter((_, index) => Object.values(output.models[index] ?? {}).some(Boolean)).map((model) => model.row);
    if (rowsWithErrors.length > 0) expandedRows.set(new Set([...untracked(expandedRows), ...rowsWithErrors]));
    if (!output.result) return;
    await props.onSubmit(output.result);
  };

  const fieldError = (id: string, message: string | undefined) =>
    message ? (
      <Text testID={partID(`${id}-error`)} class={ERROR_CLASS}>
        {message}
      </Text>
    ) : null;

  return {
    partID, isEdit, canOpenSaved, savedId, form, setField, busy, err, fieldError, update, hasLogo, logoProviderId, pickedLogoUrl,
    storedLogo, remote, unsupportedReference, supportsDiscovery, discovery, setDiscovery, canonicalNote, canonicalOptions,
    discoverModels, discovering, discoveryError, discoveredModels, addDiscoveredModels, hiddenBlankRow, modelErrors, expandedRows,
    toggleRow, setModel, toggleCapability, addRow, setHeader, headerErrors, certificateOpen, setTls, submit,
  };
}

export type ProviderFormState = ReturnType<typeof createProviderForm>;
