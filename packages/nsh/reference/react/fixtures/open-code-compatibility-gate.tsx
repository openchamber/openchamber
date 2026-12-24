import { useLayoutEffect, useRef, useState } from "react";

import { OpenCodeCompatibilityGate } from "@/components/update/OpenCodeCompatibilityGate";
import { prefetchOpenCodeCompatibility } from "@/components/update/openCodeCompatibilityCheck";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";

import { compatibilityGate, gateStates, GATE_ID, REMOTE_V1, UPDATED_V1, V2 } from "../../../src/ui/open-code-compatibility-gate.states";
import type { CompatibilityFixtureState } from "../../../src/ui/open-code-compatibility-gate.states";
import { LogoProviders } from "./openchamber-logo";

const CONNECTION_EVENT = "reference-gate-connection-changed";
const subscribe = (listener: () => void) => {
  window.addEventListener(CONNECTION_EVENT, listener);
  return () => window.removeEventListener(CONNECTION_EVENT, listener);
};

function Scenario({ state }: { state: CompatibilityFixtureState }) {
  const { t } = useI18n();
  const [ready, setReady] = useState(false);
  const [enabled, setEnabled] = useState(state.enabled ?? true);
  const frame = useRef<HTMLDivElement | null>(null);
  const [verdict] = useState(() => compatibilityGate<typeof V2>());
  const [recovery] = useState(() => compatibilityGate<Response>());
  const next = useRef(state.initial);
  const recover = useRef(state.recovery);
  const switched = useRef(false);

  useLayoutEffect(() => {
    const originalFetch = window.fetch;
    const descriptors = new Map(["__OPENCHAMBER_ELECTRON__", "__OPENCHAMBER_LOCAL_ORIGIN__", "__OPENCHAMBER_API_BASE_URL__", "__OPENCHAMBER_DESKTOP__"].map((key) => [key, Object.getOwnPropertyDescriptor(window, key)]));
    if (state.desktop) {
      const invoke = async (command: string) => {
        if (command !== "desktop_managed_opencode_compatible") return undefined;
        if (state.desktop === "throws") throw new Error("Old desktop host");
        if (state.desktop === "pending") return (await verdict.promise).state === "compatible";
        return state.desktop === "ready";
      };
      Object.defineProperties(window, {
        __OPENCHAMBER_ELECTRON__: { configurable: true, value: { runtime: "electron" } },
        __OPENCHAMBER_LOCAL_ORIGIN__: { configurable: true, value: location.origin },
        __OPENCHAMBER_API_BASE_URL__: { configurable: true, writable: true, value: location.origin },
        __OPENCHAMBER_DESKTOP__: { configurable: true, value: { invoke } },
      });
    }
    let reads = 0;
    window.fetch = async (input, init) => {
      const path = new URL(input instanceof Request ? input.url : input, location.href).pathname;
      if (path === "/api/opencode/compatibility") {
        reads += 1;
        if (reads === 1 && state.prefetch === "failed") return new Response(null, { status: 401 });
        if (reads === 1 && state.pending && !switched.current) return Response.json(await verdict.promise);
        if (next.current === state.initial && state.readFails) return new Response(null, { status: 503 });
        if (next.current === state.initial && state.unavailable) return Response.json({ ...state.initial, state: "unavailable", version: null });
        if (reads === 1 || switched.current || next.current !== state.initial) return Response.json(next.current);
        if (recover.current === "hold") return recovery.promise;
        if (recover.current === "restart") return Response.json(V2);
        if (recover.current === "unavailable") return Response.json({ ...state.initial, state: "unavailable", version: null });
        return Response.json(UPDATED_V1);
      }
      if (path === "/api/config/reload" || path === "/api/opencode/install-v2") {
        if (recover.current === "fail") return new Response(null, { status: 500 });
        return recovery.promise;
      }
      if (path.startsWith("/auth/session")) return new Response(null, { status: 401 });
      return originalFetch(input, init);
    };
    if (state.prefetch) prefetchOpenCodeCompatibility();
    setReady(true);
    return () => {
      window.fetch = originalFetch;
      for (const [key, descriptor] of descriptors) {
        if (descriptor) Object.defineProperty(window, key, descriptor);
        else Reflect.deleteProperty(window, key);
      }
    };
  }, [recovery, state, verdict]);

  useLayoutEffect(() => {
    const root = frame.current;
    if (!root) return;
    const tag = () => {
      const section = root.querySelector("section");
      if (!section) return;
      section.closest(".overlay-scrollbar-wrapper")?.setAttribute("data-testid", GATE_ID);
      section.querySelector("[role=alert]")?.setAttribute("data-testid", `${GATE_ID}-error`);
      section.querySelector("a")?.setAttribute("data-testid", `${GATE_ID}-guide`);
      section.querySelector("[data-oc-host-switcher]")?.setAttribute("data-testid", `${GATE_ID}-switch-machine`);
      section.querySelectorAll("p")[0]?.setAttribute("data-testid", `${GATE_ID}-description`);
      section.querySelectorAll("p")[1]?.matches(".select-text") && section.querySelectorAll("p")[1]?.setAttribute("data-testid", `${GATE_ID}-binary`);
      section.querySelector("h1 + p + [aria-hidden]")?.setAttribute("data-testid", `${GATE_ID}-versions`);
      for (const button of section.querySelectorAll("button")) {
        const text = button.textContent?.trim();
        if ([t("opencodeCompatibility.install"), t("opencodeCompatibility.installing"), t("opencodeCompatibility.update")].includes(text ?? "")) button.setAttribute("data-testid", `${GATE_ID}-install`);
        if ([t("opencodeCompatibility.reconnect"), t("opencodeCompatibility.reconnecting")].includes(text ?? "")) button.setAttribute("data-testid", `${GATE_ID}-check`);
      }
    };
    const observer = new MutationObserver(tag);
    observer.observe(root, { childList: true, subtree: true });
    tag();
    return () => observer.disconnect();
  }, [ready, t]);

  const connect = (value: typeof V2) => {
    next.current = value;
    window.dispatchEvent(new Event(CONNECTION_EVENT));
  };
  const switchRuntime = () => {
    switched.current = true;
    next.current = REMOTE_V1;
    Object.defineProperty(window, "__OPENCHAMBER_API_BASE_URL__", { configurable: true, writable: true, value: "https://remote.example.test" });
    window.dispatchEvent(new CustomEvent("openchamber:runtime-endpoint-changed"));
  };
  const controls = [
    ["enable", "Enable", () => setEnabled(true)],
    ["disable", "Disable", () => setEnabled(false)],
    ["complete-check", "Complete check", () => verdict.finish(V2)],
    ["connect-v1", "Connect to v1", () => connect(REMOTE_V1)],
    ["connect-v2", "Connect to v2", () => connect(V2)],
    ["switch-runtime", "Switch runtime", switchRuntime],
    ["complete-recovery", "Complete recovery", () => recovery.finish(Response.json({ success: true }))],
    ["complete-stale-recovery", "Complete stale recovery", () => recovery.finish(Response.json(UPDATED_V1))],
    ["retry-ready", "Allow retry", () => { recover.current = undefined; }],
  ] as const;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
        {controls.map(([id, label, run]) => <Button key={id} data-testid={`${GATE_ID}-${id}`} size="xs" onClick={run}>{label}</Button>)}
      </div>
      <div ref={frame} data-testid={`${GATE_ID}-frame`} dir={state.rtl ? "rtl" : "ltr"} style={{ width: state.width ?? 490, height: 540 }}>
        {ready ? <OpenCodeCompatibilityGate enabled={enabled} subscribeForRecheck={subscribe}>
          <main data-testid={`${GATE_ID}-app`}>Application mounted</main>
        </OpenCodeCompatibilityGate> : null}
      </div>
    </div>
  );
}

function Fixture() {
  const { setLocale } = useI18n();
  const [selected, setSelected] = useState(gateStates[0]);
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
        {gateStates.map((state) => <Button key={state.id} size="xs" data-testid={`${GATE_ID}-state-${state.id}`} onClick={() => setSelected(state)}>{state.id}</Button>)}
        <Button size="xs" data-testid={`${GATE_ID}-arabic`} onClick={() => void setLocale("ar")}>العربية</Button>
      </div>
      <Scenario key={selected.id} state={selected} />
    </div>
  );
}

export function OpenCodeCompatibilityGateFixture() {
  return <LogoProviders><Fixture /></LogoProviders>;
}
