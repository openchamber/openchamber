import { signal, Text, View } from "nsh";

import type { collectFieldAnswer, defaultFieldValues, fieldLabel, firstUnansweredField, isAnswerableField } from "@/components/sections/providers/provider-oauth";
import type { FormField, FormValue, IntegrationKeyMethod } from "@/lib/opencode/model";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Input } from "./input/input";
import { ProviderFormFields } from "./provider-form-fields";
import { SettingsInfoHint } from "./settings-info-hint";
import { toast } from "./toast";

export interface IntegrationKeyRequest {
  integrationID: string;
  key: string;
  answer?: Record<string, FormValue>;
}

export type ProviderFieldRules = {
  isAnswerableField: typeof isAnswerableField;
  defaultFieldValues: typeof defaultFieldValues;
  firstUnansweredField: typeof firstUnansweredField;
  collectFieldAnswer: typeof collectFieldAnswer;
  fieldLabel: typeof fieldLabel;
};

export type ProviderApiKeyFormProps = {
  integrationId: string;
  keyMethod: IntegrationKeyMethod | undefined;
  connectKey: (request: IntegrationKeyRequest) => Promise<void>;
  onSaved: () => void;
  fieldRules?: ProviderFieldRules;
  testID?: string;
};

const NO_FIELDS: FormField[] = [];

const sub = (testID: string | undefined, part: string) => (testID ? `${testID}-${part}` : undefined);

export function ProviderApiKeyForm(props: ProviderApiKeyFormProps) {
  const fields = () => {
    const rules = props.fieldRules;
    return rules ? (props.keyMethod?.form ?? NO_FIELDS).filter(rules.isAnswerableField) : NO_FIELDS;
  };
  const apiKey = signal("");
  const editedValues = signal<Record<string, FormValue>>({});
  const fieldValues = () => ({ ...(props.fieldRules?.defaultFieldValues(fields()) ?? {}), ...editedValues() });
  const fieldError = signal<string | null>(null);
  const saving = signal(false);

  const save = async () => {
    const key = apiKey().trim();
    if (!key) {
      toast.error(t("settings.providers.page.toast.apiKeyRequired"));
      return;
    }
    const rules = props.fieldRules;
    const unanswered = rules?.firstUnansweredField(fields(), fieldValues()) ?? null;
    if (unanswered && rules) {
      fieldError.set(t("settings.providers.page.auth.oauth.promptRequired", { field: rules.fieldLabel(unanswered) }));
      return;
    }
    fieldError.set(null);

    const request: IntegrationKeyRequest = { integrationID: props.integrationId, key };
    const answer = rules?.collectFieldAnswer(fields(), fieldValues()) ?? {};
    if (Object.keys(answer).length > 0) request.answer = answer;
    saving.set(true);
    try {
      await props.connectKey(request);
      toast.success(t("settings.providers.page.toast.apiKeySaved"));
      apiKey.set("");
      props.onSaved();
    } catch {
      toast.error(t("settings.providers.page.toast.apiKeySaveFailed"));
    } finally {
      saving.set(false);
    }
  };

  return (
    <View testID={props.testID} class="gap-3">
      <View testID={sub(props.testID, "row")} class="flex-col gap-2 @xl:flex-row @xl:items-center">
        <Input
          testID={sub(props.testID, "key")}
          value={apiKey()}
          onChange={(next) => apiKey.set(next)}
          onSubmit={() => void save()}
          placeholder={t("settings.providers.page.auth.apiKeyPlaceholder")}
          label={t("settings.providers.page.auth.apiKeyLabel")}
          class="flex-1"
          inputClass="font-mono text-[12px]"
        />
        <View class="shrink-0 flex-row items-center gap-1.5">
          <Button
            testID={sub(props.testID, "save")}
            size="xs"
            class="font-normal"
            onPress={() => void save()}
            disabled={saving()}
            label={saving() ? t("settings.providers.page.actions.saving") : t("settings.providers.page.actions.saveKey")}
          />
          <SettingsInfoHint>{t("settings.providers.page.auth.apiKeyTooltip")}</SettingsInfoHint>
        </View>
      </View>
      {fields().length > 0 ? (
        <ProviderFormFields
          fields={fields()}
          values={fieldValues()}
          onChange={(fieldKey: string, value: FormValue) => editedValues.set({ ...editedValues(), [fieldKey]: value })}
        />
      ) : null}
      {fieldError() ? (
        <Text testID={sub(props.testID, "error")} class="text-[12.5px] leading-[18px] text-status-error">{fieldError() ?? ""}</Text>
      ) : null}
    </View>
  );
}
