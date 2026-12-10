import { ProviderLogo } from "@/components/ui/ProviderLogo";
import { useUIStore } from "@/stores/useUIStore";

import { providerLogoStates } from "../../../src/ui/provider-logo.states";
import { Tag } from "./tag";

useUIStore.setState({
  customProviderIcons: Object.fromEntries(
    providerLogoStates.filter((state) => state.customIcon).map((state) => [state.providerId, state.customIcon]),
  ),
});

export function ProviderLogoFixture() {
  return (
    <div style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: 16, padding: 16 }}>
      {providerLogoStates.map((state) => (
        <Tag key={state.id} id={state.id} last={state.tint}>
          <ProviderLogo providerId={state.providerId} tint={state.tint} alt={state.alt} className={state.class} />
        </Tag>
      ))}
    </div>
  );
}
