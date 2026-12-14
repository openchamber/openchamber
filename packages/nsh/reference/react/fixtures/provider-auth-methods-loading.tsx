import { useLayoutEffect } from "react";

import { ProviderAuthMethodsLoading } from "@/components/sections/providers/ProviderAuthMethodsLoading";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as frenchDictionary } from "@/lib/i18n/messages/fr";

import { providerAuthMethodsLoadingLocale, providerAuthMethodsLoadingStates } from "../../../src/ui/provider-auth-methods-loading.states";
import { Tag } from "./tag";

export function ProviderAuthMethodsLoadingFixture() {
  useLayoutEffect(() => {
    const { locale, dictionary } = useI18nStore.getState();
    useI18nStore.setState({ locale: providerAuthMethodsLoadingLocale, dictionary: frenchDictionary });
    return () => useI18nStore.setState({ locale, dictionary });
  }, []);

  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {providerAuthMethodsLoadingStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <Tag id={id}>
              <ProviderAuthMethodsLoading {...props} />
            </Tag>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
