import type { GitSettingsState } from "../../src/ui/git-settings.states";

export function stubGitSettingsRequests(state: GitSettingsState, record: (event: string) => void = () => {}) {
  const nativeFetch = globalThis.fetch;
  let saved = state.load === "pending" || state.load === "failed" ? {} : state.load;

  globalThis.fetch = async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (!url.includes("/api/config/settings?")) return nativeFetch(input, init);

    if (init?.method === "PUT") {
      const body = String(init.body);
      record(`write:${body}`);
      if (state.failSave) return new Response("{}", { status: 503 });
      saved = { ...saved, ...JSON.parse(body) };
    } else {
      record("read");
      if (state.load === "pending") return new Promise<Response>(() => {});
      if (state.load === "failed") return new Response("{}", { status: 503 });
    }

    return new Response(JSON.stringify(saved), { headers: { "content-type": "application/json" } });
  };

  return () => { globalThis.fetch = nativeFetch; };
}
