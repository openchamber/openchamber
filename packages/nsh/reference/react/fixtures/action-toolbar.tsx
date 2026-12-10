import { ActionToolbar } from "@/components/ui/action-toolbar";
import { I18nProvider } from "@/lib/i18n";
import { toolbarActions, toolbarWidths } from "../../../src/ui/action-toolbar/action-toolbar.states";

export function ActionToolbarFixture() {
  return <I18nProvider><div className="flex flex-col gap-4 p-4">
    {toolbarWidths.map(width => <div key={width} data-testid={`row-${width}`} style={{ width }}>
      <ActionToolbar fold groups={[toolbarActions.map(action => ({
        ...action, buttonAttributes: { "data-testid": `${action.id}-${width}` },
      }))]} />
    </div>)}
  </div></I18nProvider>;
}
