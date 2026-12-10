import { ContextUsageDisplay } from "@/components/ui/ContextUsageDisplay";
import { I18nProvider } from "@/lib/i18n";
import { usageStates } from "../../../src/ui/context-usage-display/context-usage.states";

export function ContextUsageDisplayFixture() {
  return <I18nProvider><div className="flex flex-col items-start gap-3 p-4">
    {usageStates.map(state => <div key={state.id} data-testid={state.id}>
      <ContextUsageDisplay {...state} contextLimit={100000} cost={0.25} onClick={state.id === "pressed" ? () => {} : undefined} />
    </div>)}
  </div></I18nProvider>;
}
