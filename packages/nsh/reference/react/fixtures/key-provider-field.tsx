import { CompatibleKeyProviderField, SttKeyProviderField } from "@/components/sections/openchamber/KeyProviderField";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { useConfigStore } from "@/stores/useConfigStore";

import { KEY_PROVIDER_FIXTURE, keyProviderFieldStates } from "../../../src/ui/key-provider-field.states";
import { Tagger } from "./tag";

useConfigStore.setState({
  openaiCompatibleKeyProvider: undefined,
  sttKeyProvider: undefined,
  voiceApiKeys: { openai: false, openaiCompatible: KEY_PROVIDER_FIXTURE.compatibleTyped, stt: KEY_PROVIDER_FIXTURE.sttTyped },
});

export function KeyProviderFieldFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {keyProviderFieldStates.map(({ id, width, direction, field, props }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
              {field === "compatible" ? <CompatibleKeyProviderField {...props} /> : <SttKeyProviderField {...props} />}
            </div>
          ))}
          <Tagger
            apply={(root) => {
              for (const { id } of keyProviderFieldStates) {
                const field = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
                if (!field) continue;
                field.setAttribute("data-testid", id);
                field.querySelector('[role="status"]')?.setAttribute("data-testid", `${id}-status`);
                field.querySelector('button[aria-label="OpenCode provider key"]')?.setAttribute("data-testid", `${id}-select`);
              }
            }}
          />
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
