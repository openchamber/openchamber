import { useLayoutEffect, useState } from "react";

import { DesktopHostSwitcherDialog } from "@/components/desktop/DesktopHostSwitcher";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { DesktopSshInstanceStatus } from "@/lib/desktopSsh";
import { I18nProvider } from "@/lib/i18n";

import {
  DESKTOP_HOST_SWITCHER_LOCAL_ORIGIN,
  desktopHostSwitcherHosts,
  desktopHostSwitcherStates,
} from "../../../src/ui/desktop-host-switcher.states";

const sshHosts = () => desktopHostSwitcherHosts.filter((host) => host.ssh);

async function answer(command: string, args: { url?: string }) {
  switch (command) {
    case "desktop_hosts_get":
      return {
        hosts: desktopHostSwitcherHosts.map(({ id, label, url }) => ({ id, label, url, apiUrl: url })),
        defaultHostId: "local",
        localOrigin: DESKTOP_HOST_SWITCHER_LOCAL_ORIGIN,
      };
    case "desktop_ssh_instances_get":
      return { instances: sshHosts().map((host) => ({ id: host.id, sshCommand: `ssh ${host.id}` })) };
    case "desktop_ssh_status":
      return sshHosts().map((host) => {
        const status: DesktopSshInstanceStatus = {
          id: host.id,
          phase: host.sshPhase ?? "idle",
          startedByUs: false,
          retryAttempt: 0,
          requiresUserAction: false,
          updatedAtMs: 0,
        };
        if (host.sshPhase === "ready") status.localUrl = host.url;
        return status;
      });
    case "desktop_host_probe":
      return desktopHostSwitcherHosts.find((host) => args.url?.startsWith(host.url))?.probe ?? { status: "ok", latencyMs: 1 };
    default:
      return null;
  }
}

function installDesktop() {
  Object.assign(window, {
    __OPENCHAMBER_ELECTRON__: { runtime: "electron" },
    __OPENCHAMBER_LOCAL_ORIGIN__: DESKTOP_HOST_SWITCHER_LOCAL_ORIGIN,
    __OPENCHAMBER_API_BASE_URL__: DESKTOP_HOST_SWITCHER_LOCAL_ORIGIN,
    __OPENCHAMBER_DESKTOP__: {
      invoke: answer,
    },
  });
  return true;
}

function tagSwitchDialog() {
  const id = desktopHostSwitcherStates[0]?.id;
  const dialog = document.querySelector('[role="dialog"]');
  if (!id || !dialog) return;
  dialog.setAttribute("data-testid", `${id}-switch-dialog`);
  const buttons = [...dialog.querySelectorAll("button")].filter((button) => button.getAttribute("data-slot") !== "dialog-close" && button.textContent?.trim());
  const retry = buttons.at(-1);
  retry?.setAttribute("data-testid", `${id}-retry`);
  if (buttons.length >= 2) buttons.at(-2)?.setAttribute("data-testid", `${id}-switch-to-local`);
}

function tagParts() {
  tagSwitchDialog();
  for (const { id } of desktopHostSwitcherStates) {
    const root = document.querySelector(`[data-testid="${id}-frame"] > div`);
    if (!root) continue;
    root.setAttribute("data-testid", id);
    root.querySelector(":scope > div:first-child button")?.setAttribute("data-testid", `${id}-refresh`);
    root.querySelector(":scope > div.border-t button")?.setAttribute("data-testid", `${id}-add`);
    const ids = ["local", ...desktopHostSwitcherHosts.map((host) => host.id)];
    root.querySelectorAll(":scope .group.flex.items-center").forEach((row, index) => {
      const hostId = ids[index];
      if (!hostId) return;
      row.setAttribute("data-testid", `${id}-host-${hostId}`);
      const buttons = [...row.querySelectorAll("button")];
      buttons[0]?.setAttribute("data-testid", `${id}-switch-${hostId}`);
      buttons.at(-1)?.setAttribute("data-testid", `${id}-window-${hostId}`);
      buttons.at(-2)?.setAttribute("data-testid", `${id}-default-${hostId}`);
      row.querySelector('button[aria-label^="Switch"] .typography-micro.truncate:not(.font-mono)')?.setAttribute("data-testid", `${id}-status-${hostId}`);
      if (buttons.length === 4) buttons[1]?.setAttribute("data-testid", `${id}-connect-${hostId}`);
    });
  }
}

function Tagging() {
  useLayoutEffect(() => {
    const observer = new MutationObserver(tagParts);
    tagParts();
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  return null;
}

export function DesktopHostSwitcherDialogFixture() {
  useState(installDesktop);
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {desktopHostSwitcherStates.map(({ id, width, direction }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
              <DesktopHostSwitcherDialog open embedded onOpenChange={() => undefined} />
            </div>
          ))}
          <Tagging />
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
