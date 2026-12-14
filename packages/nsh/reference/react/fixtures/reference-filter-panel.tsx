import { DirectionProvider } from "@base-ui/react/direction-provider";
import { useLayoutEffect, useRef } from "react";

import { ReferenceFilterPanel } from "@/components/references/referenceFilterPanel";
import type { ReferenceFilterLabelSection } from "@/components/references/referenceFilterPanel";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import type { Label, RuntimeAPIs, SourceControlAPI, SourceControlBindingRead } from "@/lib/api/types";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { githubLikeDescriptor } from "@/lib/source-control/providers/descriptor.fixture";
import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";

import {
  referenceFilterLabelChoices,
  referenceFilterLabelError,
  referenceFilterPanelColumns,
  referenceFilterPanelStates,
} from "../../../src/ui/reference-filter-panel.states";
import type { ReferenceFilterPanelState } from "../../../src/ui/reference-filter-panel.states";

const descriptor = githubLikeDescriptor();
const endpoint = { displayUrl: "https://github.com/team/repo", fingerprint: "reference-filter-fixture" };
const unsupportedReads = new Set<string>();
const sourceControl = {
  async repositoryBinding(directory): Promise<SourceControlBindingRead> {
    const repository = {
      repositoryId: directory,
      configRevision: "fixture",
      bare: false,
      remotes: [{ name: "origin", fetch: endpoint, push: endpoint }],
    };
    return {
      status: "bound",
      repository,
      revision: 1,
      binding: {
        repositoryId: directory,
        revision: 1,
        providers: [{
          provider: "github",
          instance: "github.com",
          accountId: "fixture",
          primaryRemote: "origin",
          readiness: "ready",
          endpoint,
          repository: { owner: "team", name: "repo" },
        }],
        remotes: [],
        auxiliary: [],
        state: "bound",
        configRevision: repository.configRevision,
      },
    };
  },
  async referenceLabels({ directory }) {
    switch (directory.split("/").pop()) {
      case "loading": return new Promise<Label[]>(() => {});
      case "error": throw new Error(referenceFilterLabelError);
      case "unsupported":
        unsupportedReads.add(directory);
        throw Object.assign(new Error(), { code: "SOURCE_CONTROL_CAPABILITY_UNSUPPORTED" });
      case "ready": return referenceFilterLabelChoices;
      default: return [];
    }
  },
} satisfies Pick<SourceControlAPI, "repositoryBinding" | "referenceLabels">;
// SAFETY: the provider-label path only calls repositoryBinding and referenceLabels; the other runtime APIs are unused here.
const fixtureAPIs = { sourceControl } as RuntimeAPIs;

function setProvider(state: ReferenceFilterPanelState) {
  if (state.labelSection?.kind !== "provider") return;
  const ordered = state.provider ? [descriptor] : [];
  useSourceControlProviderRegistry.setState({
    ordered,
    byId: new Map(ordered.map((entry) => [entry.id, entry])),
    status: "ready",
    holdsList: true,
  });
}

function tag(element: Element | null | undefined, id: string) {
  element?.setAttribute("data-testid", id);
}

function tagSavedRows(list: Element | null, prefix: string, mobile: boolean, allCount = 0) {
  tag(list, `${prefix}-list`);
  for (const row of list?.querySelectorAll("[data-index]") ?? []) {
    const index = Number(row.getAttribute("data-index")) + allCount;
    tag(row.querySelector(mobile ? "button" : '[role="option"]'), `${prefix}-option-${index}`);
  }
}

function tagDesktopGroups(content: HTMLElement, state: ReferenceFilterPanelState) {
  const headings = [...content.querySelectorAll('[data-slot="dropdown-menu-label"]')];
  for (const [index, group] of state.groups.entries()) {
    const heading = headings[index];
    const body = heading?.nextElementSibling;
    const prefix = `${state.id}-group-${index}`;
    tag(heading, prefix);
    if (group.searchable) {
      tag(body?.querySelector('input[role="combobox"]'), `${prefix}-search`);
      tagSavedRows(body?.querySelector('[role="listbox"]') ?? null, prefix, false);
    } else {
      body?.querySelectorAll('[role="menuitemradio"]').forEach((item, position) => tag(item, `${prefix}-option-${position}`));
    }
  }
  tag(headings[state.groups.length], `${state.id}-labels-heading`);
}

function tagLabelChoices(container: Element, prefix: string, mobile: boolean, limit: string) {
  const status = [...container.querySelectorAll('[role="status"]')];
  tag(status.find((node) => node.textContent === limit), `${prefix}-limit`);
  const notice = status.find((node) => node.textContent !== limit);
  tag(notice, notice?.querySelector('use[href="#oc-loader-4"]') ? `${prefix}-loading` : `${prefix}-empty`);
  tag(container.querySelector('[role="alert"]'), `${prefix}-error`);
  const rows = mobile
    ? container.querySelectorAll(":scope > div > button:not([aria-expanded])")
    : container.querySelectorAll("[cmdk-item]");
  for (const row of rows) {
    const name = row.textContent?.trim() ?? "";
    const isClear = row.querySelector('use[href="#oc-close"]') !== null;
    tag(row, isClear ? `${prefix}-clear` : `${prefix}-choice-${name}`);
  }
}

function waitingForUnsupported(state: ReferenceFilterPanelState, labels: Element | null | undefined) {
  const section = state.labelSection;
  return state.provider === "unsupported" && section?.kind === "provider" && section.directory !== null
    && (labels != null || !unsupportedReads.has(section.directory));
}

function tagDesktop(content: HTMLElement, state: ReferenceFilterPanelState, limit: string) {
  const command = content.querySelector("[cmdk-root]");
  if (waitingForUnsupported(state, command)) return;
  tag(content, `${state.id}-menu`);
  tagDesktopGroups(content, state);
  const prefix = `${state.id}-labels`;
  const toggle = content.querySelector('[data-slot="dropdown-menu-item"][aria-expanded]');
  tag(toggle, `${prefix}-toggle`);
  tag(toggle?.parentElement, `${prefix}-section`);
  tag(command, `${prefix}-root`);
  if (command) tagLabelChoices(command, prefix, false, limit);
  if (state.clearAll) tag(content.querySelector('[data-slot="dropdown-menu-item"]:not([aria-expanded])'), `${state.id}-clear-all`);
}

function tagMobile(content: HTMLElement, state: ReferenceFilterPanelState, limit: string) {
  const sections = [...content.querySelectorAll('[role="group"]')].filter((section) => !section.hasAttribute("data-saved-filter-list"));
  const labels = sections[state.groups.length];
  if (waitingForUnsupported(state, labels)) return;
  tag(content, `${state.id}-sheet`);
  tag(content.querySelector("h2 + button"), "panel-close");
  for (const [index, group] of state.groups.entries()) {
    const section = sections[index];
    const prefix = `${state.id}-group-${index}`;
    tag(section, prefix);
    const rows = section?.querySelectorAll(":scope > div > button");
    rows?.forEach((item, position) => tag(item, `${prefix}-option-${position}`));
    if (group.searchable) {
      tag(section?.querySelector("input")?.parentElement?.parentElement, `${prefix}-search`);
      tagSavedRows(section?.querySelector("[data-saved-filter-list]") ?? null, prefix, true, group.options.filter((option) => option.value === "").length);
    }
  }
  if (labels) {
    const prefix = `${state.id}-labels`;
    tag(labels, `${prefix}-section`);
    tag(labels.querySelector("button[aria-expanded]"), `${prefix}-toggle`);
    tag(labels.querySelector("input")?.parentElement?.parentElement, `${prefix}-search`);
    tagLabelChoices(labels, prefix, true, limit);
  }
  if (state.clearAll) {
    const buttons = [...content.querySelectorAll("button")];
    tag(buttons.at(-1), `${state.id}-clear-all`);
  }
}

function FilterMatrix() {
  const { t } = useI18n();
  const lastTrigger = useRef<ReferenceFilterPanelState | null>(null);
  const limit = t("references.picker.filter.labels.limit", { count: 20 });

  useLayoutEffect(() => {
    const fixture = document.getElementById("fixture");
    if (!fixture) return;
    const previousRegistry = useSourceControlProviderRegistry.getState();
    const run = () => {
      observer.disconnect();
      for (const { id, summary } of referenceFilterPanelStates) {
        const trigger = fixture.querySelector(`[data-testid="${id}-frame"] > button`);
        tag(trigger, id);
        if (summary) tag(trigger?.querySelector(":scope > span > span"), `${id}-summary`);
      }
      const sheetRoot = document.getElementById("mobile-overlay-root");
      const sheet = sheetRoot?.querySelector<HTMLElement>('[role="dialog"]');
      if (sheetRoot && sheet && lastTrigger.current?.mobile) {
        tagMobile(sheet, lastTrigger.current, limit);
        if (sheetRoot.parentElement === document.body) fixture.append(sheetRoot);
      }
      const owner = fixture.querySelector('button[aria-haspopup="menu"][aria-expanded="true"]')?.getAttribute("data-testid");
      const state = referenceFilterPanelStates.find((entry) => entry.id === owner);
      const menu = document.querySelector<HTMLElement>('[data-slot="dropdown-menu-content"]:not([data-closed])');
      if (menu && state) {
        menu.dir = state.direction;
        tagDesktop(menu, state, limit);
        let portal: HTMLElement = menu;
        while (portal.parentElement && portal.parentElement !== document.body && portal.parentElement !== fixture) {
          portal = portal.parentElement;
        }
        if (portal.parentElement === document.body) fixture.append(portal);
      }
      observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["aria-expanded", "data-index", "data-value"] });
    };
    const observer = new MutationObserver(run);
    run();
    return () => {
      observer.disconnect();
      useSourceControlProviderRegistry.setState(previousRegistry);
    };
  }, [limit]);

  return (
    <div style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: 16 }}>
      {referenceFilterPanelColumns.map((column) => (
        <div key={column[0].id} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 }}>
          {column.map((state) => {
            const activate = () => {
              if (lastTrigger.current === state) return;
              lastTrigger.current = state;
              setProvider(state);
            };
            const labelSection: ReferenceFilterLabelSection | null = state.labelSection
              ? { ...state.labelSection, onChange: () => undefined }
              : null;
            return (
              <div
                key={state.id}
                dir={state.direction}
                data-testid={`${state.id}-frame`}
                style={{ width: state.width, display: "flex", alignItems: "center" }}
                onClickCapture={activate}
                onKeyDownCapture={activate}
              >
                <DirectionProvider direction={state.direction}>
                  <ReferenceFilterPanel
                    title={state.title}
                    summary={state.summary}
                    appearance={state.appearance}
                    mobile={state.mobile}
                    ariaLabel={state.ariaLabel}
                    triggerTitle={state.triggerTitle}
                    groups={state.groups.map((group) => ({ ...group, onSelect: () => undefined }))}
                    labelSection={labelSection}
                    onClearAll={state.clearAll ? () => undefined : undefined}
                  />
                </DirectionProvider>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

export function ReferenceFilterPanelFixture() {
  return (
    <RuntimeAPIContext.Provider value={fixtureAPIs}>
      <I18nProvider><FilterMatrix /></I18nProvider>
    </RuntimeAPIContext.Provider>
  );
}
