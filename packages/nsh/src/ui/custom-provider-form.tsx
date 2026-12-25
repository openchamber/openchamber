import { View } from "nsh";

import type { CustomProviderFormState, CustomProviderPersistPlan, DiscoveredModel } from "@/components/sections/providers/custom-provider-form";

import { Button } from "./button";
import type { ConnectableProvider } from "./canonical-provider-picker";
import { t } from "../lib/i18n";
import type { ModelDiscoveryRequest, CustomProviderIconOption } from "./custom-provider-form-model";
import { createProviderForm } from "./custom-provider-form-state";
import { createProviderSections } from "./custom-provider-form-sections";

export type { CustomProviderIconOption } from "./custom-provider-form-model";

export type CatalogProviders = ConnectableProvider[] | "loading" | "failed";

export type CustomProviderFormProps = {
  directory?: string | null;
  existingProviderIDs: ReadonlySet<string>;
  catalogProviders: CatalogProviders;
  disabledProviders?: readonly string[];
  busy?: boolean;
  mode?: "create" | "edit";
  initialValues?: CustomProviderFormState;
  allowExistingAuth?: boolean;
  authFailureHint?: string | null;
  onSubmit: (plan: CustomProviderPersistPlan) => void | Promise<void>;
  onCancel?: () => void;
  onDisconnect?: () => void | Promise<void>;
  onOpenSavedProvider?: (id: string) => void;
  remote?: boolean;
  isProviderCreationPending?: (id: string) => boolean;
  hasProviderLogo?: (providerId: string) => boolean;
  customProviderIcons?: readonly CustomProviderIconOption[];
  logoUploadSupported?: boolean;
  logoPreviewUrl?: (file: File) => string | null;
  discoverModels?: (request: ModelDiscoveryRequest, directory: string | null | undefined) => Promise<DiscoveredModel[]>;
  testID?: string;
};

export function CustomProviderForm(props: CustomProviderFormProps) {
  const state = createProviderForm(props);
  const { partID, isEdit, busy, remote, unsupportedReference, submit } = state;

  const sections = createProviderSections(state, props);
  const { providerSection, modelsSection, headersSection, certificateSection } = sections;

  return (
    <View testID={props.testID} class="flex-col">
      {providerSection()}
      {modelsSection()}
      {headersSection()}
      {!remote() ? certificateSection() : null}
      <View class="flex-row flex-wrap items-center gap-2 py-4">
        {props.onCancel ? (
          <Button
            testID={partID("back")}
            variant="outline"
            size="xs"
            class="font-normal"
            disabled={busy()}
            onPress={() => props.onCancel?.()}
            label={t("settings.providers.page.custom.actions.back")}
          />
        ) : null}
        {props.onDisconnect ? (
          <Button
            testID={partID("disconnect")}
            variant="destructive"
            size="xs"
            class="font-normal"
            disabled={busy()}
            onPress={() => void props.onDisconnect?.()}
            label={t("settings.providers.page.actions.disconnect")}
          />
        ) : null}
        <Button
          testID={partID("submit")}
          size="xs"
          class="font-normal"
          disabled={busy() || unsupportedReference()}
          onPress={() => void submit()}
          label={
            busy()
              ? t("settings.providers.page.actions.saving")
              : isEdit()
                ? t("settings.providers.page.custom.actions.update")
                : t("settings.providers.page.custom.actions.save")
          }
        />
      </View>
    </View>
  );
}
