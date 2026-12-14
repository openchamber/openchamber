import { useLayoutEffect, useState } from "react";

import { MobileMachines } from "@/apps/MobileMachineList";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useI18n, useI18nStore } from "@/lib/i18n";
import { accountActions, useOpenChamberAccountStore } from "@/stores/useOpenChamberAccountStore";

import { accountMachineRows, fixtureHubMachines, fixtureSavedIds, machineModes, machineStatus, waitingFlow } from "../../../src/ui/mobile-machine-list.states";
import type { MachineMode } from "../../../src/ui/mobile-machine-list.states";
import { LogoProviders } from "./openchamber-logo";
import { PortalsInFixture } from "./portals";
import { Tag, Tagger } from "./tag";

function Samples({ mode, change }: { mode: MachineMode; change: (next: MachineMode) => void }) {
  const { t, label, direction } = useI18n();
  const [disabled, setDisabled] = useState(false);
  const [welcome, setWelcome] = useState(true);
  return (
    <TooltipProvider>
      <PortalsInFixture />
      <Tagger apply={(root) => {
        const panel = root.querySelector('[data-testid="phone-machines"]');
        const buttons = [...panel?.querySelectorAll("button") ?? []];
        for (const [id, title] of [
          ...accountMachineRows.map((row) => [row.serverId, row.name]),
          ...fixtureHubMachines.map((row) => [row.serverId, row.name]),
          ["account-fixture-account", "developer@example.test"],
          ["sign-in", t("mobile.connect.account.signIn")],
          ["sign-in-code-open", t("settings.account.actions.openBrowser")],
          ["sign-in-code-cancel", t("settings.common.actions.cancel")],
        ]) {
          buttons.find((button) => button.textContent?.trim().startsWith(title ?? ""))?.setAttribute("data-testid", `phone-machines-${id}`);
        }
      }} />
      <div className="flex flex-col items-start gap-3 bg-background p-4 text-foreground">
        <div className="flex max-w-[520px] flex-wrap gap-2">
          {machineModes.map((next) => <button type="button" key={next} data-testid={`mode-${next}`} onClick={() => change(next)}>{next}</button>)}
          <button type="button" data-testid="mode-disabled" onClick={() => setDisabled(!disabled)}>Disable machine actions</button>
          <button type="button" data-testid="mode-welcome" onClick={() => setWelcome(!welcome)}>Toggle welcome</button>
          <button type="button" data-testid="mode-arabic" onClick={() => void useI18nStore.getState().setLocale("ar")}>{label("ar")}</button>
        </div>
        <div dir={direction} style={{ width: 305 }}>
          <Tag key={mode} id="phone-machines">
            <MobileMachines savedIds={fixtureSavedIds} disabled={disabled} welcome={welcome}
              connector={async () => "connected"} hub={mode === "ready" ? () => undefined : null} />
          </Tag>
        </div>
      </div>
    </TooltipProvider>
  );
}

export function MobileMachinesFixture() {
  const [mode, setMode] = useState<MachineMode>("ready");
  const [ready, setReady] = useState(false);

  const change = (next: MachineMode) => {
    accountActions.machines = async () => {
      if (next === "loading") return new Promise(() => undefined);
      if (next === "load-error") return { ok: false, reason: { kind: "unreachable" } };
      return { ok: true, value: next === "ready" ? accountMachineRows : [] };
    };
    accountActions.startSignIn = async () => {
      if (next === "sign-in-busy") return new Promise(() => undefined);
      if (next === "sign-in-error") return { ok: false, reason: { kind: "unreachable" } };
      useOpenChamberAccountStore.setState({ status: machineStatus(next, true) });
      return { ok: true, value: waitingFlow };
    };
    accountActions.cancelSignIn = async () => {
      useOpenChamberAccountStore.setState({ status: machineStatus(next) });
      return { ok: true, value: undefined };
    };
    useOpenChamberAccountStore.setState({ status: machineStatus(next) });
    setMode(next);
  };

  useLayoutEffect(() => {
    const previous = useOpenChamberAccountStore.getState();
    const actions = { ...accountActions };
    const fetch = window.fetch;
    const open = window.open;
    window.open = () => null;
    window.fetch = async (input, init) => {
      const url = input instanceof Request ? input.url : input.toString();
      if (url.includes("/api/openchamber/nodes")) return Response.json({ nodes: fixtureHubMachines });
      return fetch(input, init);
    };
    accountActions.load = async () => {};
    accountActions.refresh = async () => {};
    accountActions.connectGrant = async (_accountId, target) => {
      if (target.machineDeviceId === "fixture-desktop") return new Promise(() => undefined);
      if (target.machineDeviceId === "fixture-fail") return { ok: false, reason: { kind: "unreachable" } };
      return { ok: true, value: { status: "rejected", code: "approval_required", approvalUrl: "https://example.test/approve" } };
    };
    change("ready");
    setReady(true);
    return () => {
      Object.assign(accountActions, actions);
      window.fetch = fetch;
      window.open = open;
      useOpenChamberAccountStore.setState(previous);
    };
  }, []);
  return ready ? <LogoProviders><Samples mode={mode} change={change} /></LogoProviders> : null;
}
