import { useLayoutEffect, useState } from "react";

import { McpPage } from "@/components/sections/mcp/McpPage";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";
import { useMcpConfigStore } from "@/stores/useMcpConfigStore";
import { useMcpStore } from "@/stores/useMcpStore";
import { useProjectsStore } from "@/stores/useProjectsStore";

import { mcpDirectory, mcpEchoUrl, mcpIntegration, mcpName, mcpPageState } from "../../../src/ui/mcp-page.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const state = mcpPageState(new URLSearchParams(location.search).get("state") ?? "");
const writes: (() => void)[] = [];
const showServer = (server: ReturnType<typeof useMcpConfigStore.getState>["mcpServers"][number], selected = server.name) => useMcpConfigStore.setState({
  selectedMcpName: selected, mcpServers: [server], getMcpByName: (name) => name === server.name ? server : undefined,
});

export function McpPageFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const original = globalThis.fetch;
    const config = useMcpConfigStore.getState();
    const runtime = useMcpStore.getState();
    const projects = useProjectsStore.getState();
    const sdk = opencodeClient.getSdkClient();
    const list = sdk.integration.list;
    const scoped = opencodeClient.getScopedSdkClient;
    const policies = opencodeClient.getIntegrationPolicies;
    const listMcp = opencodeClient.listMcpServers;
    const form = state.form;
    const configured = form ? {
      name: form.name, scope: form.scope, disabled: form.disabled, legacy: state.legacy,
      environment: Object.fromEntries(form.environment.map(({ key, value }) => [key, value])),
      ...(form.type === "remote" ? { type: "remote" as const, url: form.url } : { type: "local" as const, command: form.command, cwd: form.cwd }),
    } : null;
    const statuses = { [mcpName]: { name: mcpName, status: state.status, integrationID: "mcp_fixture" } };
    opencodeClient.getScopedSdkClient = () => sdk;
    sdk.integration.list = async () => ({ location: { directory: mcpDirectory }, data: state.methods ? [mcpIntegration(state.methods, state.saved)] : [] });
    opencodeClient.getIntegrationPolicies = async () => [];
    opencodeClient.listMcpServers = async () => Object.values(statuses);
    useProjectsStore.setState({ projects: state.hasCheckout ? [{ id: "mcp-fixture", path: mcpDirectory }] : [], activeProjectId: state.hasCheckout ? "mcp-fixture" : null });
    useMcpStore.setState({ refresh: async () => undefined, getStatusForDirectory: () => statuses, connect: async () => undefined, disconnect: async () => undefined });
    useMcpConfigStore.setState({
      selectedMcpName: form ? form.name || mcpName : null, mcpDraft: state.isNew && form ? { ...form, name: form.name || mcpName } : null,
      mcpServers: configured && !state.isNew ? [configured] : [],
      getMcpByName: () => state.isNew ? undefined : configured ?? undefined,
      createMcp: async () => ({ ok: true }), deleteMcp: async () => ({ ok: true }),
      updateMcp: async () => {
        if (state.hold) await new Promise<void>((resolve) => { writes.push(resolve); });
        return { ok: true };
      },
    });
    globalThis.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input), location.origin);
      if (url.pathname === "/api/config/settings") return Promise.resolve(Response.json({ projects: useProjectsStore.getState().projects, activeProjectId: useProjectsStore.getState().activeProjectId }));
      if (url.pathname.startsWith("/api/")) return Promise.resolve(Response.json({}));
      return original(input, init);
    };
    setReady(true);
    return () => {
      globalThis.fetch = original; sdk.integration.list = list; opencodeClient.getScopedSdkClient = scoped; opencodeClient.getIntegrationPolicies = policies; opencodeClient.listMcpServers = listMcp;
      useMcpConfigStore.setState(config); useMcpStore.setState(runtime); useProjectsStore.setState(projects);
    };
  }, []);
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ padding: 16 }} dir={state.rtl ? "rtl" : "ltr"}>
          {state.hold ? <div className="flex gap-2">
            <button type="button" data-testid="mcp-release" onClick={() => writes.shift()?.()}>Finish write</button>
            <button type="button" data-testid="mcp-echo" onClick={() => {
              const server = useMcpConfigStore.getState().getMcpByName(mcpName);
              if (server?.type === "remote") showServer({ ...server, url: mcpEchoUrl });
            }}>Echo catalog</button>
            <button type="button" data-testid="mcp-switch" onClick={() => {
              const server = useMcpConfigStore.getState().getMcpByName(mcpName);
              if (server?.type === "remote") showServer({ ...server, name: "other", url: `${mcpEchoUrl} ` });
            }}>Select other</button>
          </div> : null}
          <div data-testid={state.id} style={{ width: state.width, height: 720 }}>{ready ? <McpPage /> : null}</div>
          <Tagger apply={(root) => {
            const scope = root.querySelector(`[data-testid="${state.id}"]`);
            const labels = useI18nStore.getState().dictionary;
            const controls = { authorize: labels["settings.mcp.page.actions.authorize"], "sign-in-again": labels["settings.mcp.page.actions.signInAgain"], connect: labels["settings.mcp.page.actions.connect"],
              advanced: labels["settings.mcp.page.advanced.configure"], import: labels["settings.mcp.page.server.importJson"], delete: labels["settings.common.actions.delete"] };
            for (const [part, label] of Object.entries(controls)) [...scope?.querySelectorAll("button") ?? []].find((node) => node.textContent?.trim().startsWith(label))?.setAttribute("data-testid", `${state.id}-${part}`);
          }} />
          <PortalsInFixture />
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
