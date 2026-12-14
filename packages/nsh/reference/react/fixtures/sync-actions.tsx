import { useLayoutEffect, useRef, useState } from "react";

import { TooltipProvider } from "@/components/ui/tooltip";
import { SyncActions } from "@/components/views/git/SyncActions";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as french } from "@/lib/i18n/messages/fr";

import { syncActionsStates } from "../../../src/ui/sync-actions.states";
import { PortalsInFixture } from "./portals";

type Frame = (typeof syncActionsStates)[number];
const noop = () => undefined;

function tag(element: Element | null | undefined, id: string) {
  if (element) element.setAttribute("data-testid", id);
}

function tagTooltip(trigger: Element | null | undefined, id: string) {
  const popupId = trigger?.getAttribute("aria-describedby");
  if (popupId) tag(document.getElementById(popupId), id);
}

function tagFrame({ id, props, density }: Frame) {
  const root = document.querySelector(`[data-testid="${id}-frame"] > div`);
  if (!root) return;
  const primary = root.querySelector("button");
  const more = root.querySelector('[data-slot="dropdown-menu-trigger"]');
  tag(root, id);
  tag(primary, `${id}-primary`);
  tag(more, `${id}-more`);
  tag(primary?.querySelector("[data-spinner]"), `${id}-spinner`);
  if (density !== "tight" && (density !== "compact" || (props.aheadCount ?? 0) > 0 || (props.behindCount ?? 0) > 0)) {
    tag(primary?.querySelector(".sync-actions__text"), `${id}-label`);
  }
  tagTooltip(primary?.parentElement, `${id}-primary-tooltip`);
  tagTooltip(more?.parentElement, `${id}-more-tooltip`);

  const popupId = more?.getAttribute("aria-controls");
  const popup = popupId ? document.getElementById(popupId) : null;
  if (!popup) return;
  const [push, pull, ...fetches] = popup.querySelectorAll('[role="menuitem"]');
  tag(push, `${id}-push`);
  tag(pull, `${id}-pull`);
  tag(popup.querySelector('[data-slot="dropdown-menu-separator"]'), `${id}-separator`);
  for (const [index, remote] of props.remotes.entries()) {
    const row = fetches[index];
    if (!row) continue;
    tag(row, `${id}-fetch-${remote.name}`);
    tag(row.querySelector(".typography-ui-label"), `${id}-fetch-label-${remote.name}`);
    tag(row.querySelector(".typography-meta"), `${id}-fetch-url-${remote.name}`);
    const remove = row.querySelector("button");
    tag(remove, `${id}-remove-${remote.name}`);
    tag(remove?.querySelector("[data-spinner]"), `${id}-remove-spinner-${remote.name}`);
    tagTooltip(remove?.closest('[data-slot="tooltip-trigger"]'), `${id}-remove-tooltip-${remote.name}`);
  }
}

function SyncTags() {
  useLayoutEffect(() => {
    const apply = () => {
      for (const state of syncActionsStates) tagFrame(state);
    };
    const observer = new MutationObserver(apply);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-controls", "aria-describedby"],
    });
    apply();
    return () => observer.disconnect();
  }, []);
  return null;
}

function SyncFrame({ id, width, direction, density, props, canRemove, defaultMenuOpen }: Frame) {
  const frame = useRef<HTMLDivElement>(null);
  const [removing, setRemoving] = useState(props.removingRemoteName);
  useLayoutEffect(() => {
    if (defaultMenuOpen) frame.current?.querySelector<HTMLButtonElement>('[data-slot="dropdown-menu-trigger"]')?.click();
  }, [defaultMenuOpen]);

  return (
    <div style={{ width: 320 }}>
      <div
        ref={frame}
        dir={direction}
        data-testid={`${id}-frame`}
        data-git-header-compact={density === "compact" ? "" : undefined}
        data-git-header-tight={density === "tight" ? "" : undefined}
        style={{ width, display: "flex" }}
      >
        <SyncActions
          {...props}
          removingRemoteName={removing}
          onFetch={noop}
          onPull={noop}
          onSync={noop}
          onPublish={noop}
          onChooseSyncTargets={noop}
          onRemoveRemote={canRemove ? (remote) => setRemoving(remote.name) : undefined}
        />
      </div>
    </div>
  );
}

export function SyncActionsFixture() {
  useLayoutEffect(() => {
    const { locale, dictionary } = useI18nStore.getState();
    useI18nStore.setState({ locale: "fr", dictionary: french });
    return () => useI18nStore.setState({ locale, dictionary });
  }, []);

  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300}>
        <SyncTags />
        <PortalsInFixture />
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-start", gap: "28px 12px", width: 1064, padding: "32px 32px 208px" }}>
          {syncActionsStates.map((state) => <SyncFrame key={state.id} {...state} />)}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
