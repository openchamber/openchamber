import { DeviceFlowCode } from "@/components/sections/openchamber/DeviceFlowCode";
import { I18nProvider } from "@/lib/i18n";

import { deviceFlowCodeColumns, deviceFlowCodeStates } from "../../../src/ui/device-flow-code.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id } of deviceFlowCodeStates) {
    const card = root.querySelector(`[data-testid="${id}-frame"] > div`);
    if (!card) continue;

    card.setAttribute("data-testid", id);
    card.querySelector("p")?.setAttribute("data-testid", `${id}-description`);
    card.querySelector("code")?.setAttribute("data-testid", `${id}-code`);
    card.querySelector("[data-busy-dots]")?.parentElement?.setAttribute("data-testid", `${id}-status`);
    const [open, cancel] = card.querySelectorAll("button");
    open?.setAttribute("data-testid", `${id}-open`);
    cancel?.setAttribute("data-testid", `${id}-cancel`);
  }
}

export function DeviceFlowCodeFixture() {
  return (
    <I18nProvider>
      <Tagger apply={tag} />
      <style>{".device-flow-code-fixture [data-busy-dots] > .invisible { visibility: visible; opacity: 0; }"}</style>
      <div className="device-flow-code-fixture flex w-fit items-start gap-3 bg-background p-4 text-foreground">
        {deviceFlowCodeColumns.map((column) => (
          <div key={column[0]?.id} className="flex flex-col items-start gap-3">
            {column.map(({ id, width, direction, props }) => (
              <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
                <DeviceFlowCode {...props} onOpen={() => undefined} onCancel={() => undefined} />
              </div>
            ))}
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
