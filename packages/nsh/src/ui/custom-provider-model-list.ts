import { computed, signal, untracked } from "nsh";
import type { Signal } from "nsh";

import { createModelRow } from "@/components/sections/providers/custom-provider-form";
import type { CustomProviderFormState } from "@/components/sections/providers/custom-provider-form";
import { useProviderDiscovery } from "@/hooks/useProviderDiscovery";

import { useHook } from "../state/hooks/use-hook";

type Discovery = NonNullable<CustomProviderFormState["discovery"]>;

type ModelListProps = {
  directory?: string | null;
  mode?: "create" | "edit";
  initialValues?: CustomProviderFormState;
};

export function createProviderModelList(props: ModelListProps, form: Signal<CustomProviderFormState>, onDiscoveryChange: (blankRow: string | null) => void) {
  const isEdit = () => props.mode === "edit";
  const supportsDiscovery = useHook(() => useProviderDiscovery(props.directory ?? null, form().providerID));
  const discovery = computed(() => {
    const chosen = form().discovery;
    if (supportsDiscovery() && !isEdit() && chosen === undefined) return { format: "openai" as const };
    return supportsDiscovery() || isEdit() ? chosen : undefined;
  });
  const placeholderRow = signal(untracked(() => (isEdit() ? undefined : form().models[0]?.row)));
  const hiddenBlankRow = computed(() => {
    const [only, ...others] = form().models;
    return Boolean(discovery() && placeholderRow() && only && others.length === 0 && only.row === placeholderRow() && !only.id && !only.name);
  });

  const setDiscovery = (value: Discovery | null) => {
    const current = untracked(form);
    const blank = !value && current.models.length === 0 ? createModelRow() : null;
    if (blank) placeholderRow.set(blank.row);
    onDiscoveryChange(blank?.row ?? null);
    form.set({
      ...current,
      discovery: value ? { ...untracked(() => props.initialValues)?.discovery, ...value } : null,
      models: blank ? [blank] : current.models,
    });
  };

  const addRow = () => {
    const row = createModelRow();
    const current = untracked(form);
    form.set({ ...current, models: untracked(hiddenBlankRow) ? [row] : [...current.models, row] });
    return row;
  };

  const submittedForm = (): CustomProviderFormState =>
    untracked(() => {
      const current = form();
      const listed = discovery();
      return { ...current, discovery: isEdit() ? listed : (listed ?? undefined), models: hiddenBlankRow() ? [] : current.models };
    });

  return { supportsDiscovery, discovery, hiddenBlankRow, setDiscovery, addRow, submittedForm };
}
