import { useCallback, useLayoutEffect, useRef, useState } from "react";

import { MobileConnectionHeartbeat } from "@/apps/MobileConnectionHeartbeat";
import { Button } from "@/components/ui/button";
import { ClockPausedContext } from "@/hooks/clockPausedContext";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";

import { heartbeatLifecycleId, heartbeatStatesFor } from "../../../src/ui/mobile-connection-heartbeat.states";
import { Tagger } from "./tag";

const params = new URLSearchParams(location.search);
const lifecycle = params.get("unit") === heartbeatLifecycleId || params.get("lifecycle") === "true";
const states = heartbeatStatesFor(params.get("unit"));

function tagText(node: ChildNode | null | undefined, id: string) {
  if (!(node instanceof Text)) return;
  const span = node.ownerDocument.createElement("span");
  span.dataset.testid = id;
  node.replaceWith(span);
  span.append(node);
}

function tagPlot(root: HTMLElement, id: string, latency?: number | null) {
  const frame = root.querySelector(`[data-heartbeat="${id}"]`);
  const plot = frame?.firstElementChild;
  if (!plot) return;
  plot.setAttribute("data-testid", id);
  const readout = plot.nextElementSibling?.lastElementChild;
  readout?.querySelector("svg")?.setAttribute("data-testid", `${id}-pulse`);
  if (latency === null) {
    tagText(readout?.lastChild, `${id}-no-answer`);
    return;
  }
  if (latency === undefined) return;
  const visible = readout?.querySelector(':scope > span[aria-hidden="true"]');
  const reels = visible?.querySelectorAll('[dir="ltr"] > span');
  String(latency).split("").forEach((digit, index) => {
    reels?.[index]?.firstElementChild?.children[Number(digit)]?.setAttribute("data-testid", `${id}-digit-${index}`);
  });
  tagText(visible?.lastChild, `${id}-unit`);
}

function Heartbeats() {
  const [ready, setReady] = useState(false);
  const [mounted, setMounted] = useState(true);
  const [foreground, setForeground] = useState(true);
  const latestAnswer = useRef<((latency: number | null) => void) | null>(null);
  const { t } = useI18n();
  const noAnswer = t("mobile.instances.heartbeat.noAnswer");
  const tag = useCallback((root: HTMLElement) => {
    for (const { id, latency } of states) tagPlot(root, id, latency);
    if (lifecycle) {
      const frame = root.querySelector('[data-heartbeat="heartbeat-live"]');
      const readout = frame?.firstElementChild?.nextElementSibling?.lastElementChild;
      const description = readout?.querySelector(".sr-only")?.textContent ?? "";
      const match = description.match(/\d+/)?.[0];
      const latency = readout?.textContent?.includes(noAnswer) ? null : match ? Number(match) : undefined;
      tagPlot(root, "heartbeat-live", latency);
    }
  }, [noAnswer]);
  useLayoutEffect(() => {
    const originalFetch = window.fetch;
    const originalNow = performance.now;
    const visibility = Object.getOwnPropertyDescriptor(document, "visibilityState");
    let now = performance.now();
    let observed = 0;
    const inactive = states[0]?.inactive === true;
    if (inactive || lifecycle) Object.defineProperty(document, "visibilityState", { configurable: true, get: () => inactive ? "hidden" : "visible" });
    performance.now = () => now;
    window.fetch = (input, init) => {
      const path = new URL(input instanceof Request ? input.url : input, location.href).pathname;
      if (path !== "/health") return originalFetch(input, init);
      const start = now;
      const respond = (latency: number | null) => {
        if (latency === null) return new Response(null, { status: 503 });
        const response = new Response(null, { status: 200 });
        Object.defineProperty(response, "ok", { get: () => { now = start + latency; return true; } });
        return response;
      };
      if (lifecycle) return new Promise<Response>((resolve) => { latestAnswer.current = (latency) => resolve(respond(latency)); });
      const latency = states[observed++]?.latency;
      if (latency === undefined) return new Promise<Response>(() => undefined);
      return Promise.resolve(respond(latency));
    };
    const locale = states[0]?.locale;
    if (locale) void useI18nStore.getState().setLocale(locale).then(() => setReady(true));
    else setReady(true);
    return () => {
      window.fetch = originalFetch;
      performance.now = originalNow;
      if (visibility) Object.defineProperty(document, "visibilityState", visibility);
      else Reflect.deleteProperty(document, "visibilityState");
    };
  }, []);

  if (!ready) return null;
  if (lifecycle) {
    return (
      <div className="flex w-[360px] flex-col bg-background p-4">
        <Tagger apply={tag} />
        {mounted ? <div data-heartbeat="heartbeat-live"><MobileConnectionHeartbeat status={t("mobile.instances.status.connectedDirect")} /></div> : null}
        <Button data-testid="heartbeat-answer" onClick={() => latestAnswer.current?.(42)}>Answer ping</Button>
        <Button data-testid="heartbeat-answer-slow" onClick={() => latestAnswer.current?.(128)}>Answer slowly</Button>
        <Button data-testid="heartbeat-fail" onClick={() => latestAnswer.current?.(null)}>Fail ping</Button>
        <Button data-testid="heartbeat-toggle-foreground" onClick={() => {
          const next = !foreground;
          Object.defineProperty(document, "visibilityState", { configurable: true, get: () => next ? "visible" : "hidden" });
          document.dispatchEvent(new Event("visibilitychange"));
          setForeground(next);
        }}>Toggle foreground</Button>
        <Button data-testid="heartbeat-late-answer" onClick={() => {
          const answer = latestAnswer.current;
          setTimeout(() => answer?.(42), 500);
        }}>Answer later</Button>
        <Button data-testid="heartbeat-unmount" onClick={() => setMounted(false)}>Unmount</Button>
      </div>
    );
  }
  return (
    <ClockPausedContext.Provider value>
      <div className="flex flex-col items-start gap-3 bg-background p-4 text-foreground">
        <Tagger apply={tag} />
        {states.map(({ id, width, direction, status, statusKey }) => (
          <div key={id} dir={direction} data-heartbeat={id} className="flex flex-col" style={{ width }}>
            <MobileConnectionHeartbeat status={status || statusKey ? (
              <span className="flex min-w-0 items-center gap-2 typography-meta text-foreground">
                <span data-testid={`${id}-status-dot`} className="size-1.5 shrink-0 rounded-full bg-[var(--status-success)]" aria-hidden />
                <span data-testid={`${id}-status`} className="truncate">{status ?? (statusKey ? t(statusKey) : "")}</span>
              </span>
            ) : null} />
          </div>
        ))}
      </div>
    </ClockPausedContext.Provider>
  );
}

export function MobileConnectionHeartbeatFixture() {
  return <I18nProvider><Heartbeats /></I18nProvider>;
}
