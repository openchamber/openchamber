import { useLayoutEffect, useState } from "react";
import { OpenCode } from "@opencode/client";

import { McpOAuthSignIn } from "@/components/sections/mcp/McpOAuthSignIn";
import { I18nProvider } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";

import { mcpOAuthSignInIDs as ids, mcpOAuthSignInStates } from "../../../src/ui/mcp-o-auth-sign-in.states";
import { Tagger } from "./tag";

function tagSignIn(root: HTMLElement) {
  for (const { id, integration, props } of mcpOAuthSignInStates) {
    const signIn = root.querySelector(`[data-testid="${ids.frame(id)}"]`)?.firstElementChild;
    if (!signIn || !integration) continue;
    signIn.setAttribute("data-testid", id);
    const methods = integration.methods.filter((method) => method.type === "oauth");
    const showStart = (props.showStartButton ?? true) || methods.length > 1;
    methods.forEach((method, index) => {
      const row = signIn.children[index];
      if (!row) return;
      row.setAttribute("data-testid", ids.method(id, method.id));
      const start = showStart ? row.firstElementChild?.querySelector("button") : undefined;
      start?.setAttribute("data-testid", ids.part(id, method.id, "connect"));
      const prompt = row.children[showStart ? 1 : 0];
      if (!prompt) return;
      prompt.querySelector("input")?.setAttribute("data-testid", ids.part(id, method.id, "field-workspace-input"));
      const actions = prompt.lastElementChild?.querySelectorAll("button");
      actions?.[0]?.setAttribute("data-testid", ids.part(id, method.id, "continue"));
      actions?.[1]?.setAttribute("data-testid", ids.part(id, method.id, "cancel"));
      prompt.querySelector("p[dir=auto]")?.setAttribute("data-testid", ids.part(id, method.id, "prompt-error"));
    });
  }
}

export function McpOAuthSignInFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const originalGlobal = opencodeClient.getSdkClient;
    const originalScoped = opencodeClient.getScopedSdkClient;
    const clients = new Map(mcpOAuthSignInStates.map(({ integration, props }) => [
      props.directory,
      OpenCode.make({
        baseUrl: "https://oauth-fixture.invalid",
        fetch: async (request) => {
          const url = new URL(request instanceof Request ? request.url : request);
          if (url.pathname === "/api/integration") {
            return integration
              ? Response.json({ location: { directory: props.directory ?? "/projects/default" }, data: [integration] })
              : new Promise<Response>(() => {});
          }
          return new Response(null, { status: 404 });
        },
      }),
    ]));
    const clientFor = (directory: string | null) => {
      const client = clients.get(directory);
      if (!client) throw new Error(`Unexpected fixture directory: ${directory}`);
      return client;
    };
    opencodeClient.getSdkClient = () => clientFor(null);
    opencodeClient.getScopedSdkClient = clientFor;
    setReady(true);
    return () => {
      opencodeClient.getSdkClient = originalGlobal;
      opencodeClient.getScopedSdkClient = originalScoped;
    };
  }, []);

  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {ready && mcpOAuthSignInStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={ids.frame(id)} style={{ width }}>
            <McpOAuthSignIn {...props} onConnected={() => undefined} />
          </div>
        ))}
      </div>
      <Tagger apply={tagSignIn} />
    </I18nProvider>
  );
}
