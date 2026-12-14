import { useLayoutEffect } from "react";

import { VoiceApiKeyField } from "@/components/sections/openchamber/VoiceApiKeyField";
import { Toaster } from "@/components/ui/sonner";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/ar";
import { useConfigStore } from "@/stores/useConfigStore";

import {
  voiceApiKeyFieldErrorID,
  voiceApiKeyFieldFixtureStore,
  voiceApiKeyFieldLocale,
  voiceApiKeyFieldStates,
} from "../../../src/ui/voice-api-key-field.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id } of voiceApiKeyFieldStates) {
    const field = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
    field?.setAttribute("data-testid", id);
    field?.querySelector('input[type="password"]')?.setAttribute("data-testid", `${id}-input`);
    field?.querySelector("button")?.setAttribute("data-testid", `${id}-remove`);
  }
  root.querySelector("[data-sonner-toast]")?.setAttribute("data-testid", voiceApiKeyFieldErrorID);
}

export function VoiceApiKeyFieldFixture() {
  useLayoutEffect(() => {
    const restoreStore = voiceApiKeyFieldFixtureStore(useConfigStore);
    const { locale, dictionary } = useI18nStore.getState();
    const bodyDirection = document.body.dir;
    document.body.dir = "ltr";
    useI18nStore.setState({ locale: voiceApiKeyFieldLocale, dictionary: dict });
    return () => {
      document.body.dir = bodyDirection;
      restoreStore();
      useI18nStore.setState({ locale, dictionary });
    };
  }, []);

  return (
    <I18nProvider>
      <Tagger apply={tag} />
      <div dir="ltr" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {voiceApiKeyFieldStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <VoiceApiKeyField {...props} />
          </div>
        ))}
      </div>
      <Toaster />
    </I18nProvider>
  );
}
