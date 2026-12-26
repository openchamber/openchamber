import { host, signal, View } from "nsh";

import { Button } from "../../src/ui/button";
import { McpPage } from "../../src/ui/mcp-page";
import type { McpPageServer } from "../../src/ui/mcp-page";
import { mcpDirectory, mcpDraft, mcpEchoUrl, mcpPageState } from "../../src/ui/mcp-page.states";
import { probe } from "../probe";

export function McpPageFixture() {
  const state = mcpPageState(String(host.params.state ?? ""));
  const server = signal<McpPageServer | null>(state.form ? { draft: state.form, isNew: state.isNew, legacy: state.legacy } : null);
  const status = signal(state.status);
  const statusError = () => { const current = status(); return "error" in current ? current.error : undefined; };
  const writes: (() => void)[] = [];
  return () => (
    <View testID="fixture" class="self-start bg-background p-4 text-foreground" style={{ direction: state.rtl ? "rtl" : "ltr" }}>
      {state.hold ? <View class="flex-row gap-2">
        <Button testID="mcp-release" size="xs" label="Finish write" onPress={() => writes.shift()?.()} />
        <Button testID="mcp-echo" size="xs" label="Echo catalog" onPress={() => server.set({ draft: { ...mcpDraft, url: mcpEchoUrl }, isNew: false })} />
        <Button testID="mcp-switch" size="xs" label="Select other" onPress={() => server.set({ draft: { ...mcpDraft, name: "other", url: `${mcpEchoUrl} ` }, isNew: false })} />
      </View> : null}
      <View class="h-[720px]" style={{ width: state.width }}>
        <McpPage testID={state.id} server={server()} directory={state.hasCheckout ? mcpDirectory : null} hasCheckout={state.hasCheckout}
          runtime={{ rawStatus: status().status, error: statusError(), blocked: state.policyBlocked, policyReady: true,
            oauthConfigured: state.methods > 0, oauthMethods: state.methods, reconnecting: false }}
          automaticReconnectAllowed={(allowed) => probe(`reconnect-allowed:${allowed}`)()}
          refreshStatus={(dir, silent) => probe(`refresh:${dir}:${silent}`)()}
          changeConnection={async (name, dir, action) => { probe(`${action}:${name}:${dir}`)();
            status.set({ status: action === "disconnect" ? "disabled" : "connected" }); return { status: status().status }; }}
          mutations={{
            createMcp: async (draft, dir) => { probe(`create:${draft.name}:${draft.type}:${dir}`)(); server.set({ draft, isNew: false }); return { ok: true }; },
            updateMcp: async (name, draft, dir) => { probe(`update:${name}:${draft.url}:${String(draft.disabled)}:${dir}`)();
              if (draft.type === "local") probe(`command:${draft.command.join(" ")}`)();
              if (state.hold) await new Promise<void>((resolve) => { writes.push(resolve); });
              return { ok: true };
            },
            deleteMcp: async (name, dir) => { probe(`delete:${name}:${dir}`)(); return { ok: true }; },
          }}
          onBack={() => server.set(null)} importDraft={() => ({ ok: false, error: "Invalid JSON" })} />
      </View>
    </View>
  );
}
