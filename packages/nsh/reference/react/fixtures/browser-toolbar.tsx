import { BrowserToolbar } from "@/components/browser/BrowserToolbar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { browserToolbarStates } from "../../../src/ui/browser-toolbar.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const tag = (element: Element | null | undefined, id: string) => element?.setAttribute("data-testid", id);

const LABELS: ReadonlyArray<[string, string]> = [
  ["Running dev servers", "home"],
  ["Back", "back"],
  ["Forward", "forward"],
  ["Reload", "reload"],
  ["Stop", "reload"],
  ["Toggle device toolbar", "device"],
  ["Annotate page", "annotate"],
  ["Reset zoom", "zoom-reset"],
];

const tagAll = (fixture: HTMLElement) => {
  for (const { id } of browserToolbarStates) {
    const root = fixture.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
    if (!root) continue;
    tag(root, id);
    root.querySelectorAll("button[aria-label]").forEach((button) => {
      const label = button.getAttribute("aria-label") ?? "";
      const match = LABELS.find(([prefix]) => label.startsWith(prefix));
      if (match) tag(button, `${id}-${match[1]}`);
    });
    tag(root.querySelector("input"), `${id}-address`);
    tag(root.querySelector('form [role="img"]'), `${id}-mark`);
    tag(root.querySelector('form > span[aria-hidden="true"]'), `${id}-shown`);
  }
};

export function BrowserToolbarFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <PortalsInFixture />
        <Tagger apply={tagAll} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {browserToolbarStates.map(({ id, width, direction, home, extras, zoomReset, props }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
              <BrowserToolbar
                {...props}
                onAddressChange={() => undefined}
                onSubmit={() => undefined}
                onForgetSuggestion={() => undefined}
                onHome={home ? () => undefined : undefined}
                onBack={() => undefined}
                onForward={() => undefined}
                onReload={() => undefined}
                onOpenExternal={() => undefined}
                onAnnotate={extras ? () => undefined : undefined}
                onToggleDeviceBar={extras ? () => undefined : undefined}
                onOpenDevTools={extras ? () => undefined : undefined}
                onHardReload={extras ? () => undefined : undefined}
                onZoomIn={extras ? () => undefined : undefined}
                onZoomOut={extras ? () => undefined : undefined}
                onZoomReset={zoomReset ? () => undefined : undefined}
                onClearCache={extras ? () => undefined : undefined}
                onClearCookies={extras ? () => undefined : undefined}
              />
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
