import { host, platform, View } from "nsh";

import type { FormField, FormValue } from "@/lib/opencode/model";

import { ProviderApiKeyForm } from "../../src/ui/provider-api-key-form";
import type { ProviderFieldRules } from "../../src/ui/provider-api-key-form";
import { providerApiKeyFormStates } from "../../src/ui/provider-api-key-form.states";
import { probe } from "../probe";

const label = (field: FormField) => field.title ?? field.key;
const blank = (value: FormValue | undefined) => value === undefined || value === "" || (Array.isArray(value) && value.length === 0);

const fieldRules: ProviderFieldRules = {
  isAnswerableField: (field): field is Exclude<FormField, { type: "external" }> => field.type !== "external",
  defaultFieldValues: () => ({}),
  firstUnansweredField: (fields, values) => fields.find((field) => field.type !== "external" && field.required === true && blank(values[field.key])) ?? null,
  collectFieldAnswer: (fields, values) => {
    const answer: Record<string, FormValue> = {};
    for (const field of fields) {
      const value = values[field.key];
      if (field.type === "external" || value === undefined || blank(value)) continue;
      answer[field.key] = String(value).trim();
    }
    return answer;
  },
  fieldLabel: label,
};

export function ProviderApiKeyFormFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const fail = host.params.failSave === "true";
  return (
    <View testID="fixture" class="self-start items-start gap-6 bg-background p-4 text-foreground">
      {providerApiKeyFormStates.map((state) => (
        <View testID={`${state.id}-frame`} class="@container" style={{ width: state.width, direction: state.direction }}>
          <ProviderApiKeyForm
            testID={state.id}
            integrationId="cloudflare-ai-gateway"
            keyMethod={state.keyMethod}
            fieldRules={fieldRules}
            connectKey={(request) => {
              probe(`${state.id}:connectKey:${JSON.stringify(request)}`)();
              return fail ? Promise.reject(new Error("refused")) : Promise.resolve();
            }}
            onSaved={probe(`${state.id}:onSaved`)}
          />
        </View>
      ))}
    </View>
  );
}
