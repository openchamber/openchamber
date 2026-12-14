import * as React from "react";

import { AboutReleaseNotes } from "@/components/sections/openchamber/AboutReleaseNotes";
import { I18nProvider } from "@/lib/i18n";

import { aboutReleaseNotesStates, describeVersion } from "../../../src/ui/about-release-notes.states";
import { Tagger } from "./tag";

const installReleaseNotesFetch = () => {
  const original = globalThis.fetch.bind(globalThis);
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input.toString(), window.location.href);
    if (!url.pathname.endsWith("/api/openchamber/release-notes")) return original(input, init);
    const state = aboutReleaseNotesStates.find((entry) => entry.version === url.searchParams.get("version"));
    if (!state?.releases) return new Response("{}", { status: 404 });
    return new Response(JSON.stringify({ releases: state.releases }), { headers: { "Content-Type": "application/json" } });
  };
};

const tagSections = (root: HTMLElement) => {
  for (const state of aboutReleaseNotesStates) {
    const section = root.querySelector(`[data-testid="${state.id}-frame"]`)?.firstElementChild;
    if (!section) continue;
    section.setAttribute("data-testid", state.id);
    section.querySelector('a[href*="/releases"]')?.setAttribute("data-testid", `${state.id}-all`);
    section.querySelectorAll(".oc-tile").forEach((card, index) => card.setAttribute("data-testid", `${state.id}-release-${index}`));
  }
};

export function AboutReleaseNotesFixture() {
  React.useState(() => {
    installReleaseNotesFetch();
    return null;
  });
  return (
    <I18nProvider>
      <Tagger apply={tagSections} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {aboutReleaseNotesStates.map((state) => (
          <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
            <AboutReleaseNotes version={state.version} since={state.since} owner={state.owner} describeVersion={describeVersion} />
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
