import { useLayoutEffect, useRef, useState } from "react";

import { TunnelSettings } from "@/components/sections/openchamber/TunnelSettings";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { invalidateSettingsCache } from "@/lib/persistence";

import { fixtureTunnelHost, tunnelFixtureGate, tunnelFixtureId, tunnelSettingsStates } from "../../../src/ui/tunnel-settings.states";

const route = "/api/openchamber/tunnel/";

const now = Date.UTC(2026, 11, 23, 12);
if (new URLSearchParams(location.search).get("unit") === "tunnel-settings") Date.now = () => now;

function Frames() {
  const { t } = useI18n();
  const [fixtures] = useState(() => tunnelSettingsStates.map((state) => {
    const recovery = tunnelFixtureGate();
    return { runtime: fixtureTunnelHost(state, undefined, state.waitForRecovery ? recovery.promise : undefined), release: recovery.release };
  }));
  const [count, setCount] = useState(0);
  const root = useRef<HTMLDivElement | null>(null);
  const active = useRef(0);
  const mounted = useRef(0);
  const advance = useRef<number | undefined>(undefined);

  useLayoutEffect(() => {
    const original = window.fetch;
    const interval = window.setInterval;
    const arm = () => {
      if (mounted.current === 0 || advance.current !== undefined || mounted.current >= fixtures.length) return;
      advance.current = window.setTimeout(() => {
        advance.current = undefined;
        invalidateSettingsCache();
        active.current = mounted.current;
        mounted.current += 1;
        setCount(mounted.current);
      }, 0);
    };
    window.setInterval = (handler, timeout, ...args) => timeout === 5000 ? 0 : interval(handler, timeout, ...args);
    window.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, location.href);
      const runtime = fixtures[active.current]?.runtime;
      if (!runtime) return original(input, init);
      if (url.pathname === "/api/config/settings") {
        if (init?.method === "PUT") {
          const saved = await runtime.writeSettings(JSON.parse(String(init.body)));
          if (!saved.ok) return Response.json({ error: "Write failed" }, { status: 500 });
        }
        return Response.json(await runtime.readSettings());
      }
      if (url.pathname === `${route}check`) return Response.json(await runtime.check(url.searchParams.get("provider") ?? undefined));
      if (url.pathname === `${route}providers`) return Response.json({ providers: await runtime.providers(new AbortController().signal) });
      if (url.pathname === `${route}start`) {
        const data = await runtime.start(JSON.parse(String(init?.body)));
        return Response.json(data, { status: data.ok ? 200 : 400 });
      }
      if (url.pathname === `${route}stop`) {
        await runtime.stop();
        return Response.json({ ok: true });
      }
      if (url.pathname === `${route}status`) {
        arm();
        try {
          return Response.json(await runtime.status(init?.signal ?? undefined));
        } catch (error) {
          if (error instanceof Error && error.message === "http") return Response.json({ error: "Read failed" }, { status: 500 });
          throw error;
        }
      }
      return original(input, init);
    };
    invalidateSettingsCache();
    mounted.current = 1;
    setCount(1);
    return () => {
      window.clearTimeout(advance.current);
      window.fetch = original;
      window.setInterval = interval;
      invalidateSettingsCache();
    };
  }, [fixtures]);

  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    const tag = () => {
      for (const state of tunnelSettingsStates) {
        const id = tunnelFixtureId(state.name);
        const unit = element.querySelector(`[data-testid="${id}"]`);
        if (!unit) continue;
        const actions = new Map([
          [t("settings.openchamber.tunnel.actions.startTunnel"), "start"],
          [t("settings.openchamber.tunnel.actions.startingTunnel"), "start"],
          [t("settings.openchamber.tunnel.actions.stopTunnel"), "stop"],
          [t("settings.openchamber.tunnel.actions.stopping"), "stop"],
          [t("settings.openchamber.tunnel.actions.newConnectLink"), "new-link"],
          [t("settings.openchamber.tunnel.actions.retry"), "retry"],
          [t("settings.common.actions.create"), "create"],
          [t("settings.common.actions.copyAll"), "copy"],
          [t("settings.openchamber.tunnel.actions.copied"), "copy"],
          [t("settings.openchamber.tunnel.actions.browseConfigFileAria"), "browse"],
          [t("settings.openchamber.tunnel.actions.clearConfigFileAria"), "clear"],
          [t("settings.openchamber.tunnel.option.mode.quick.label"), "modes-quick"],
          [t("settings.openchamber.tunnel.option.mode.managedRemote.label"), "modes-managed-remote"],
          [t("settings.openchamber.tunnel.option.mode.managedLocal.label"), "modes-managed-local"],
          ["staging-box", "preset-preset-1"],
          ["صندوق الاختبار", "preset-preset-2"],
        ]);
        for (const button of unit.querySelectorAll("button")) {
          const name = actions.get(button.getAttribute("aria-label") || button.textContent?.trim() || "");
          if (name) button.setAttribute("data-testid", `${id}-${name}`);
        }
        unit.querySelector("img")?.setAttribute("data-testid", `${id}-qr`);
        const pickers = ["provider", ...(state.provider === "tailscale" ? ["https-port"] : []), "bootstrap-ttl", "session-ttl"];
        const choices = unit.querySelectorAll('[role="combobox"]');
        pickers.forEach((name, index) => {
          const choice = index < pickers.length - 2 ? choices[index] : choices[choices.length - pickers.length + index];
          choice?.setAttribute("data-testid", `${id}-${name}`);
        });
        const inputs = new Map([
          [t("settings.openchamber.tunnel.field.configurationFilePlaceholder"), "config-path"],
          [t("settings.openchamber.tunnel.field.newPresetNamePlaceholder"), "preset-name"],
          [t("settings.openchamber.tunnel.field.newPresetHostnamePlaceholder"), "preset-hostname"],
          [t("settings.openchamber.tunnel.field.newPresetTokenPlaceholder"), "preset-token"],
        ]);
        for (const input of unit.querySelectorAll("input")) {
          const name = inputs.get(input.placeholder);
          if (name) input.setAttribute("data-testid", `${id}-${name}`);
        }
      }
    };
    const observer = new MutationObserver(tag);
    observer.observe(element, { childList: true, subtree: true });
    tag();
    return () => observer.disconnect();
  }, [t]);

  return (
    <div ref={root} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 16, padding: 16 }}>
      <button data-testid="tunnel-settings-use-arabic" onClick={() => void useI18nStore.getState().setLocale("ar")}>العربية</button>
      {tunnelSettingsStates.slice(0, count).map((state, index) => {
        const id = tunnelFixtureId(state.name);
        const activate = () => { active.current = index; };
        return (
          <div key={id} data-testid={`${id}-frame`} dir={state.rtl ? "rtl" : "ltr"} className="@container" style={{ width: state.short ? 350 : 640 }}>
            {state.waitForRecovery ? <button data-testid={`${id}-recover`} onClick={() => fixtures[index]?.release()}>Release response</button> : null}
            <div data-testid={id} onPointerDownCapture={activate} onKeyDownCapture={activate} onFocusCapture={activate}>
              <TunnelSettings />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function TunnelSettingsFixture() {
  return <I18nProvider><TooltipProvider><Frames /></TooltipProvider></I18nProvider>;
}
