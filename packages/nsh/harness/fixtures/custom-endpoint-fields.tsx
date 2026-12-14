import { signal, Storage, View } from "nsh";

import { label, locale, showLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { CustomEndpointFields } from "../../src/ui/custom-endpoint-fields";
import {
  customEndpointFieldsStateRows,
  endpointFixtureError,
  endpointFixtureKey,
  savedFixtureEndpoint,
  testEndpointReport,
} from "../../src/ui/custom-endpoint-fields.states";
import type { CustomEndpointFieldsState } from "../../src/ui/custom-endpoint-fields.states";
import { probe } from "../probe";

function EndpointFrame({ state }: { state: CustomEndpointFieldsState }) {
  const { id, width, direction, props } = state;
  const customEndpoint = signal(props.customEndpoint ?? null);
  let failSave = state.failFirstSave;

  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <CustomEndpointFields
        testID={id}
        customEndpoint={customEndpoint()}
        directory={props.directory}
        setCustomEndpoint={async (endpoint) => {
          probe(`${id}:save`)();
          const { key, ...draft } = endpoint;
          await Storage.setItem(`${id}:save`, JSON.stringify(draft));
          if (key === endpointFixtureKey) probe(`${id}:replace-key`)();
          if (failSave) {
            failSave = false;
            throw new Error(endpointFixtureError);
          }
          customEndpoint.set(savedFixtureEndpoint(endpoint, customEndpoint()));
        }}
        clearCustomEndpoint={async () => {
          probe(`${id}:remove`)();
          if (state.holdRemove) await new Promise<void>(() => {});
          customEndpoint.set(null);
        }}
        testClassifier={async (custom, directory, savedCustom) => {
          probe(`${id}:test`)();
          const draft = custom && { url: custom.url, model: custom.model, format: custom.format };
          await Storage.setItem(`${id}:test`, JSON.stringify({ custom: draft, directory, savedCustom }));
          return testEndpointReport;
        }}
      />
    </View>
  );
}

export function CustomEndpointFieldsFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      <Button
        testID={locale() === "ar" ? "custom-endpoint-fields-arabic-ready" : "custom-endpoint-fields-arabic"}
        label={label("ar")}
        size="sm"
        variant="ghost"
        onPress={() => void showLocale("ar")}
      />
      {customEndpointFieldsStateRows.map((row) => (
        <View class="flex-row items-start gap-3">
          {row.map((state) => <EndpointFrame state={state} />)}
        </View>
      ))}
    </View>
  );
}
