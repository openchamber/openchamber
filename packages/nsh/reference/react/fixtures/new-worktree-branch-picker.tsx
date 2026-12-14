import { DirectionProvider } from "@base-ui/react/direction-provider";
import { useLayoutEffect, useRef, useState } from "react";

import { NewWorktreeBranchPicker } from "@/components/session/NewWorktreeBranchPicker";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import { rankBranchesForQuery } from "@/lib/worktrees/branchSearch";

import type { NewWorktreeBranchPickerState } from "../../../src/ui/new-worktree-branch-picker.states";
import { newWorktreeBranchPickerStates } from "../../../src/ui/new-worktree-branch-picker.states";

function tag(element: Element | null | undefined, id: string) {
  element?.setAttribute("data-testid", id);
}

function tagCommand(fixture: HTMLElement) {
  const trigger = fixture.querySelector<HTMLButtonElement>('[data-slot="dropdown-menu-trigger"][aria-expanded="true"]');
  const owner = trigger?.dataset.testid;
  const popupId = trigger?.getAttribute("aria-controls");
  const popup = (popupId ? document.getElementById(popupId) : null)
    ?? document.querySelector('[data-slot="dropdown-menu-content"]');
  const root = popup?.querySelector("[cmdk-root]");
  if (!owner || !root) return;

  tag(root, `${owner}-command-root`);
  for (const heading of root.querySelectorAll("[cmdk-group-heading]")) {
    tag(heading, `${owner}-command-group-${heading.textContent}`);
  }
  for (const item of root.querySelectorAll("[cmdk-item][data-value]")) {
    const id = `${owner}-command-${item.getAttribute("data-value")}`;
    tag(item, id);
    tag(item.querySelector(":scope > span"), `${id}-label`);
  }
  tag(root.querySelector("[cmdk-empty]"), `${owner}-command-empty`);
}

function tagSheet(fixture: HTMLElement, state: NewWorktreeBranchPickerState | null) {
  const overlay = document.getElementById("mobile-overlay-root");
  const dialog = overlay?.querySelector(':scope > [role="dialog"]');
  const sheet = dialog?.firstElementChild;
  if (!state || !sheet) return;

  const { id } = state;
  if (overlay?.parentElement === document.body) fixture.append(overlay);
  const [header, subheader, content] = Array.from(sheet.children);
  const search = subheader?.querySelector("input");
  tag(dialog, `${id}-dialog`);
  tag(sheet, "panel-sheet");
  tag(header, "panel-header");
  tag(header?.querySelector("h2"), "panel-title");
  tag(header?.querySelector("button"), "panel-close");
  tag(subheader, "panel-subheader");
  tag(subheader?.firstElementChild, `${id}-search`);
  tag(content, "panel-content");
  if (state.localBranches.length + state.remoteBranches.length + (state.remoteDefaults?.length ?? 0) > 200) {
    tag(content?.querySelector('[class~="pwa-overlay-scroll"]'), `${id}-scroll`);
  }

  const ranked = rankBranchesForQuery({ ...state, query: search?.value ?? "" });
  const values = (search?.value.trim()
    ? [ranked.matching.map((branch) => branch.value)]
    : [
      ranked.remoteDefaults.map((branch) => `remotes/${branch}`),
      ranked.otherLocal,
      ranked.otherRemote.map((branch) => `remotes/${branch}`),
    ]).filter((group) => group.length > 0);
  const groups = Array.from(sheet.querySelectorAll('[role="group"]'));
  groups.forEach((group, index) => {
    tag(group, `${id}-section-${group.getAttribute("aria-label")}`);
    Array.from(group.querySelectorAll("button")).forEach((row, rowIndex) => {
      const value = values[index]?.[rowIndex];
      if (!value) return;
      tag(row, `${id}-row-${value}`);
      tag(row.parentElement, `${id}-row-${value}-surface`);
    });
  });
  if (groups.length === 0) tag(content?.querySelector(".typography-meta"), `${id}-status`);
}

function BranchPickerState({ state, markMobileOpen }: {
  state: NewWorktreeBranchPickerState;
  markMobileOpen: (state: NewWorktreeBranchPickerState) => void;
}) {
  const { t } = useI18n();
  const [value, setValue] = useState(state.value);
  return (
    <div
      data-testid={`${state.id}-frame`}
      dir={state.direction}
      style={{ width: state.width }}
      onClickCapture={(event) => {
        if (state.isMobile && event.target instanceof Element
          && event.target.closest("button")?.parentElement === event.currentTarget) markMobileOpen(state);
      }}
      ref={(frame) => {
        const trigger = frame?.querySelector(":scope > button");
        tag(trigger, state.id);
        tag(trigger?.querySelector("span"), `${state.id}-label`);
      }}
    >
      <DirectionProvider direction={state.direction}>
        <NewWorktreeBranchPicker
          value={value}
          placeholder={t(state.placeholderKey)}
          title={t("session.newWorktree.selectSourceBranch")}
          localBranches={state.localBranches}
          remoteBranches={state.remoteBranches}
          remoteDefaults={state.remoteDefaults}
          isLoading={state.isLoading}
          isMobile={state.isMobile}
          disabled={state.disabled}
          onSelect={(branch) => setValue(branch.value)}
        />
      </DirectionProvider>
    </div>
  );
}

export function NewWorktreeBranchPickerFixture() {
  const activeMobile = useRef<NewWorktreeBranchPickerState | null>(null);
  const localized = location.hash === "#branch-rtl" || new URLSearchParams(location.search).get("state") === "branch-rtl";
  useLayoutEffect(() => {
    const priorLocale = useI18nStore.getState();
    if (localized) useI18nStore.setState({ locale: "ar", dictionary: arabic });
    const fixture = document.getElementById("fixture");
    if (!fixture) throw new Error("Missing branch picker fixture");
    const run = () => {
      observer.disconnect();
      tagCommand(fixture);
      tagSheet(fixture, activeMobile.current);
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["aria-expanded", "value"],
      });
    };
    const observer = new MutationObserver(run);
    run();
    return () => {
      observer.disconnect();
      if (localized) useI18nStore.setState({ locale: priorLocale.locale, dictionary: priorLocale.dictionary });
    };
  }, [localized]);

  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {newWorktreeBranchPickerStates.map((state) => (
          <BranchPickerState key={state.id} state={state} markMobileOpen={(active) => { activeMobile.current = active; }} />
        ))}
      </div>
    </I18nProvider>
  );
}
