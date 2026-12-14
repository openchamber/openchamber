import { useLayoutEffect, useState } from "react";

import { QuotaProviderLogo } from "@/components/usage/QuotaProviderLogo";
import { quotaScopeOf, useQuotaStore } from "@/stores/useQuotaStore";
import { useUIStore } from "@/stores/useUIStore";

import { QUOTA_LOGO_GUEST_ID, quotaProviderLogoStates } from "../../../src/ui/quota-provider-logo.states";

export function QuotaProviderLogoFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const { scopes } = useQuotaStore.getState();
    const { customProviderIcons } = useUIStore.getState();
    const extensionProviders = quotaProviderLogoStates.flatMap(({ props: { extension } }) =>
      extension ? [{ ...extension, guestId: QUOTA_LOGO_GUEST_ID, name: extension.id, providers: [] }] : [],
    );
    const customIcons = quotaProviderLogoStates.flatMap(({ props: { providerId, customIcon } }) =>
      customIcon ? [[providerId, customIcon] as const] : [],
    );
    useQuotaStore.setState({
      scopes: { fixture: { ...quotaScopeOf({ scopes: {} }), extensionProviders } },
    });
    useUIStore.setState({ customProviderIcons: Object.fromEntries(customIcons) });
    setReady(true);
    return () => {
      useQuotaStore.setState({ scopes });
      useUIStore.setState({ customProviderIcons });
    };
  }, []);

  if (!ready) return null;

  return (
    <div className="flex flex-col items-start gap-3 p-4">
      {quotaProviderLogoStates.map(({ id, width, direction, props: { providerId, className, tint } }) => (
        <div key={id} dir={direction} data-testid={`${id}-frame`} className="flex items-start" style={{ width }}>
          <div data-testid={id} className="flex items-start">
            <QuotaProviderLogo providerId={providerId} className={className} tint={tint} />
          </div>
        </div>
      ))}
    </div>
  );
}
