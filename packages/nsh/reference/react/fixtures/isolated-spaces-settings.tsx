import { useLayoutEffect, useState } from "react";

import { IsolatedSpacesSettings } from "@/components/sections/openchamber/IsolatedSpacesSettings";
import { useI18n } from "@/lib/i18n";
import { useUIStore } from "@/stores/useUIStore";

import { failedStop, isolatedSpacesSettingsStates, runningSpaces, unfiledSpace } from "../../../src/ui/isolated-spaces-settings.states";
import { LogoProviders } from "./openchamber-logo";
import { Tagger } from "./tag";

const params = new URLSearchParams(location.search);
const state = isolatedSpacesSettingsStates.find(({ id }) => id === params.get("state")) ?? isolatedSpacesSettingsStates[0];
const { id, options } = state;

function Frame() {
  const { t } = useI18n();
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const original = window.fetch;
    let enabled = options.enabled ?? false;
    window.fetch = async (request, init) => {
      const { pathname } = new URL(request instanceof Request ? request.url : request.toString(), location.href);
      const method = init?.method ?? (request instanceof Request ? request.method : "GET");
      const prefix = "/api/openchamber/spaces";
      if (pathname === `${prefix}/switch`) {
        if (method === "PUT") {
          if (options.write === "pending") return new Promise(() => undefined);
          if (options.write === "fail") return Response.json({ code: "space_busy", message: "A command is running." }, { status: 409 });
          enabled = !enabled;
          return Response.json({ enabled, stopped: [], stillRunning: options.write === "partial" ? [failedStop] : [] });
        }
        if (options.unknown === "error") return Response.json({ code: "space_busy", message: "Host unavailable" }, { status: 503 });
        if (options.unknown === "unread") return Response.json({ enabled, spaces: null });
        return Response.json({ enabled, spaces: enabled ? runningSpaces(options.running ?? 0) : null });
      }
      if (pathname === `${prefix}/idle-stop`) {
        if (method === "PUT") {
          if (options.idleWrite === "fail") return Response.json({ code: "space_busy", message: "Host unavailable" }, { status: 503 });
          return new Response(init?.body, { headers: { "Content-Type": "application/json" } });
        }
        if (options.idleRead === "pending") return new Promise(() => undefined);
        if (options.idleRead === "fail") return Response.json({ code: "space_busy", message: "Host unavailable" }, { status: 503 });
        return Response.json({ enabled: options.idleEnabled ?? false, hours: options.hours ?? 4 });
      }
      if (pathname === `${prefix}/places`) return Response.json({ places: [] });
      if (pathname === `${prefix}/places/local/setup`) return Response.json({ job: null });
      if (pathname === prefix) return Response.json({ spaces: options.unfiled ? [unfiledSpace, { ...unfiledSpace, id: "000000000013", name: "Gone", state: "missing" }] : [] });
      if (pathname.startsWith(`${prefix}/`)) return Response.json({}, { status: 503 });
      return original(request, init);
    };
    useUIStore.setState({ isolatedSpacesEnabled: enabled, isMobile: options.mobile ?? false });
    setReady(true);
    return () => { window.fetch = original; };
  }, []);
  return (
    <div className="flex flex-col items-start bg-background p-4 text-foreground">
      <Tagger apply={(root) => {
        const unit = root.querySelector(`[data-testid="${id}"]`);
        if (!unit) return;
        const tag = (node: Element | null | undefined, suffix: string) => node?.setAttribute("data-testid", `${id}-${suffix}`);
        const control = (label: string) => unit.querySelector(`[aria-label="${CSS.escape(label)}"]`);
        tag(unit.querySelector("section"), "controls");
        tag(control(t("settings.openchamber.spaces.field.enabledAria")), "enabled");
        tag(control(t("settings.openchamber.spaces.idleStop.enabledAria")), "idle-toggle");
        tag(control(t("settings.openchamber.spaces.idleStop.afterAria")), "hours-field");
        tag(control(t("settings.openchamber.spaces.idleStop.resetAria")), "reset");
        const notice = unit.querySelector('[role="alert"]');
        tag(notice, "notice");
        for (const button of notice?.querySelectorAll("button") ?? []) {
          if (button.textContent === t("settings.openchamber.spaces.turnOff.confirm")) tag(button, "confirm");
          if (button.textContent === t("settings.openchamber.spaces.turnOff.cancel")) tag(button, "cancel");
        }
      }} />
      <div data-testid={id} dir={state.direction} style={{ width: state.width }}>{ready ? <IsolatedSpacesSettings /> : null}</div>
    </div>
  );
}

export function IsolatedSpacesSettingsFixture() {
  return <LogoProviders><Frame /></LogoProviders>;
}
