import { useLayoutEffect, useState } from "react";
import { BehaviorPage } from "@/components/sections/behavior/BehaviorPage";
import { Button } from "@/components/ui/button";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { invalidateSettingsCache } from "@/lib/persistence";

import { agentsMdBody, behaviorPageSettings, behaviorPageStates, PROMPT } from "../../../src/ui/behavior-page.states";
import type { BehaviorPageState } from "../../../src/ui/behavior-page.states";
import { PortalsInFixture } from "./portals";
import { Tag, Tagger } from "./tag";

function fixtureNetwork(state: BehaviorPageState) {
  let disk = state.agentsMd;
  let reads = 0;
  let fileReply: (() => void) | undefined;
  let settingsReply: (() => void) | undefined;
  return {
    install() {
      const original = globalThis.fetch;
      globalThis.fetch = async (input, init) => {
        const request = new Request(input instanceof Request ? input : new URL(String(input), window.location.href), init);
        const pathname = new URL(request.url).pathname;
        if (pathname === "/api/behavior/agents-md") {
          if (request.method === "PUT") {
            const body: { content: string; expectedContent: string | null } = await request.json();
            const path = "path" in disk ? disk.path : "/test/AGENTS.md";
            if (state.conflict || body.expectedContent !== (disk.kind === "file" ? disk.content : null)) return Response.json({ error: "Changed elsewhere" }, { status: 409 });
            if (state.slowSave) await new Promise<void>((resolve) => { fileReply = resolve; });
            disk = { kind: "file", path, content: body.content };
            return Response.json({ success: true });
          }
          reads += 1;
          if (state.retrySucceeds && reads > 1) disk = { kind: "file", path: "/test/AGENTS.md", content: PROMPT };
          if (disk.kind === "pending") return new Promise<Response>(() => undefined);
          return Response.json(agentsMdBody(disk), { status: disk.kind === "error" ? disk.status : 200 });
        }
        if (pathname === "/api/config/settings") {
          if (request.method === "GET") return Response.json(state.settings ?? behaviorPageSettings);
          const body = await request.text();
          const keys = Object.keys(JSON.parse(body));
          if (state.slowSave && !(keys.length === 1 && keys[0] === "homeDirectory")) {
            await new Promise<void>((resolve) => { settingsReply = resolve; });
          }
          return new Response(body, { headers: { "Content-Type": "application/json" } });
        }
        if (pathname.startsWith("/api/")) return Response.json({});
        return original(input, init);
      };
      invalidateSettingsCache();
      return () => { globalThis.fetch = original; invalidateSettingsCache(); };
    },
    finishWrite: () => fileReply?.(),
    finishSettings: () => settingsReply?.(),
    externalEdit: () => {
      disk = { kind: "file", path: "/test/AGENTS.md", content: "edited elsewhere\n" };
      window.dispatchEvent(new Event("focus"));
    },
  };
}

function Frame({ state }: { state: BehaviorPageState }) {
  const [net] = useState(() => fixtureNetwork(state));
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const restore = net.install();
    setReady(true);
    return restore;
  }, [net]);
  return (
    <>
      {state.slowSave ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
          <Button data-testid="behavior-blur" variant="outline" size="sm">Blur</Button>
          <Button data-testid="behavior-finish-write" variant="outline" size="sm" onClick={net.finishWrite}>Finish file write</Button>
          <Button data-testid="behavior-finish-settings" variant="outline" size="sm" onClick={net.finishSettings}>Finish settings write</Button>
          <Button data-testid="behavior-external-edit" variant="outline" size="sm" onClick={net.externalEdit}>External edit</Button>
        </div>
      ) : null}
      <div dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
        {ready ? <Tag id={state.id}><BehaviorPage /></Tag> : null}
      </div>
    </>
  );
}

function Contents() {
  const { t } = useI18n();
  const [state, setState] = useState<BehaviorPageState>(behaviorPageStates[0]);
  const tag = (root: HTMLElement) => {
    const id = state.id;
    const page = root.querySelector(`[data-testid="${id}"]`);
    if (!page) return;
    page.querySelector('textarea[rows="12"]')?.setAttribute("data-testid", `${id}-prompt-field`);
    page.querySelector('textarea[rows="5"]')?.setAttribute("data-testid", `${id}-style-field`);
    page.querySelector('[data-slot="select-trigger"]')?.setAttribute("data-testid", `${id}-preset`);
    const status = page.querySelector('[role="status"]');
    status?.setAttribute("data-testid", `${id}-status`);
    status?.parentElement?.querySelector("button")?.setAttribute("data-testid", `${id}-retry`);
    for (const checkbox of page.querySelectorAll('button, input[type="checkbox"]')) {
      if (checkbox.getAttribute("aria-label") === t("settings.behavior.page.responseStyle.enableAria")) checkbox.setAttribute("data-testid", `${id}-enabled`);
    }
  };
  return (
    <>
      <PortalsInFixture />
      <Tagger apply={tag} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        <div style={{ maxWidth: 640, display: "flex", flexWrap: "wrap", gap: 4 }}>
          {behaviorPageStates.map((item) => <Button key={item.id} data-testid={`case-${item.id}`} variant="outline" size="sm" onClick={() => setState(item)}>
            {item.id.slice("behavior-page-".length)}
          </Button>)}
        </div>
        <Frame key={state.id} state={state} />
      </div>
    </>
  );
}

export function BehaviorPageFixture() {
  return <I18nProvider><Contents /></I18nProvider>;
}
