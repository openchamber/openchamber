import { useLayoutEffect, useState } from "react";

import { MachineAccessField, MachinesSection, ThisComputerSection } from "@/components/sections/machines/MachinesSection";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { useEnterprisePolicyStore } from "@/stores/useEnterprisePolicyStore";
import { useOpenChamberAccountStore } from "@/stores/useOpenChamberAccountStore";

import { account, desktopWindows, listedDevice, machine, machineFailure, machinesSectionState, pendingMachine } from "../../../src/ui/machines-section.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const noop = () => undefined;
const state = machinesSectionState(new URLSearchParams(location.search).get("state") ?? "");
const pending = () => new Promise<Response>(() => undefined);

export function MachineAccessFieldFixture() {
  const [mounted, setMounted] = useState(false);
  const [adding, setAdding] = useState(state.adding);
  useLayoutEffect(() => {
    const policy = useEnterprisePolicyStore.getState();
    const accountStore = useOpenChamberAccountStore.getState();
    const original = globalThis.fetch;
    const accounts = state.account === "signed-in" ? [account] : [];
    useEnterprisePolicyStore.setState({ status: state.policy === "unknown" ? "unknown" : "known", remoteMachines: state.policy === "on" });
    useOpenChamberAccountStore.setState({ status: state.account === "unavailable" ? null : { available: true, apiHost: "example.test", production: false, accounts, signIn: null, reachable: true, machine: null } });
    globalThis.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input), location.origin);
      const method = init?.method ?? (input instanceof Request ? input.method : "GET");
      switch (url.pathname) {
        case "/api/openchamber/nodes":
          if (state.list === "loading") return pending();
          if (state.list === "hub-off") return Promise.resolve(Response.json({ code: "enterprise_mode", error: "Unavailable" }, { status: 403 }));
          if (state.list === "error") return Promise.resolve(Response.json({ code: "ssh_failed", error: machineFailure }, { status: 502 }));
          return Promise.resolve(Response.json({ nodes: state.list === "rows" ? [machine] : [] }));
        case "/api/openchamber/enterprise-policy":
          return pending();
        case "/api/openchamber/node/status":
          if (state.local === "loading") return pending();
          if (state.local === "failed") return Promise.resolve(Response.json({}, { status: 500 }));
          return Promise.resolve(Response.json({ slots: { total: 4, busy: 0, free: 4 } }));
        case "/api/config/settings":
          if (state.local === "loading") return pending();
          return Promise.resolve(Response.json({ autoIncludesLocal: true }));
        case "/api/openchamber/node/machine-access":
          if (state.local === "loading") return pending();
          if (method === "PUT") return Promise.resolve(Response.json({ allowAccountHubs: false }));
          return Promise.resolve(Response.json({ allowAccountHubs: true }));
        case "/api/openchamber/nodes/account-machines":
          return Promise.resolve(Response.json({ machines: state.accountRows ? [pendingMachine] : [] }));
        case `/api/openchamber-account/accounts/${account.id}/machines`:
          return Promise.resolve(Response.json({ machines: state.accountRows ? [listedDevice] : [] }));
        default:
          return original(input, init);
      }
    };
    setMounted(true);
    return () => {
      globalThis.fetch = original;
      useEnterprisePolicyStore.setState(policy);
      useOpenChamberAccountStore.setState(accountStore);
    };
  }, []);
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ padding: 16 }}>
          <div data-testid={state.id} dir={state.direction} style={{ width: state.width, display: "flex", flexDirection: "column", gap: 16 }}>
            {mounted ? <>
              <ThisComputerSection />
              <MachineAccessField onChange={noop} />
              <MachinesSection windows={state.desktop ? desktopWindows : undefined} canAdd={state.canAdd} webAdding={adding} onAdd={() => setAdding(true)} onConnectPhone={state.phone ? noop : undefined} onWebAddingDone={() => setAdding(false)} />
            </> : null}
          </div>
          <Tagger apply={(root) => {
            const scope = root.querySelector(`[data-testid="${state.id}"]`);
            scope?.querySelector('[data-settings-item="machines.add"]')?.setAttribute("data-testid", `${state.id}-others-add`);
            scope?.querySelector('[data-settings-item="machines.account-hubs"] button')?.setAttribute("data-testid", `${state.id}-access`);
            scope?.querySelector('[data-settings-item="machines.auto-local"] button')?.setAttribute("data-testid", `${state.id}-local-auto`);
          }} />
          <PortalsInFixture />
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
