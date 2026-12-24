import { CompactionSettings } from "@/components/sections/openchamber/CompactionSettings";
import { I18nProvider } from "@/lib/i18n";

import { COMPACTION_SETTINGS_OPENCODE_VERSION, compactionSettingsConfig, compactionSettingsStates } from "../../../src/ui/compaction-settings.states";
import { PortalsInFixture } from "./portals";
import { Tag, Tagger } from "./tag";

let installed = false;

function installFetch() {
  if (installed) return;
  installed = true;
  const original = globalThis.fetch.bind(globalThis);
  globalThis.fetch = async (input, init) => {
    const request = new Request(input instanceof Request ? input : new URL(String(input), window.location.href), init);
    const pathname = new URL(request.url).pathname;
    if (pathname.endsWith("/config") && request.method === "GET") return Response.json([{ type: "document", info: compactionSettingsConfig }]);
    if (pathname === "/api/config/compaction") return Response.json({ success: true });
    if (pathname === "/api/opencode/compatibility") {
      return Response.json({ state: "compatible", version: COMPACTION_SETTINGS_OPENCODE_VERSION, installation: "managed", canInstall: false });
    }
    if (pathname.startsWith("/api/")) return Response.json({});
    return original(input, init);
  };
}

const SELECTS = ["keep", "buffer"];

function tagParts(root: HTMLElement) {
  for (const { id } of compactionSettingsStates) {
    const section = root.querySelector(`[data-testid="${id}"]`);
    if (!section) continue;
    const triggers = section.querySelectorAll('[data-slot="select-trigger"]');
    SELECTS.forEach((name, index) => triggers[index]?.setAttribute("data-testid", `${id}-${name}`));
    section.querySelector('[data-settings-item="sessions.compaction-auto"]')?.setAttribute("data-testid", `${id}-auto`);
    section.querySelector('[data-settings-item="sessions.background-compaction"]')?.setAttribute("data-testid", `${id}-background`);
    section.querySelector(".typography-settings-description")?.setAttribute("data-testid", `${id}-description`);
  }
}

export function CompactionSettingsFixture() {
  installFetch();
  return (
    <I18nProvider>
      <PortalsInFixture />
      <Tagger apply={tagParts} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {compactionSettingsStates.map(({ id, width, direction }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <Tag id={id}>
              <CompactionSettings />
            </Tag>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
