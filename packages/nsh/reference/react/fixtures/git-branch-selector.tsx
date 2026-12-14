import { DirectionProvider } from "@base-ui/react/direction-provider";
import { useLayoutEffect, useRef, useState } from "react";

import { BranchSelector } from "@/components/views/git/BranchSelector";
import { rememberRecentBranch } from "@/components/views/git/recentBranches";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";

import { branchSelectorPreview } from "../../../src/ui/git-branch-selector.states";

type PreviewState = ReturnType<typeof branchSelectorPreview>[number];

const rejectedCreate = new Error("Branch already exists");

function tag(element: Element | null | undefined, id: string) {
  if (element && element.getAttribute("data-testid") !== id) element.setAttribute("data-testid", id);
}

function fill(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function tagDesktopPopup(popup: HTMLElement, state: PreviewState) {
  const { id, props, notice } = state;
  const command = popup.querySelector('[data-slot="command"]');
  if (!command) return;
  tag(popup, `${id}-menu-content`);
  tag(command, `${id}-root`);
  const search = command.querySelector<HTMLInputElement>('[data-slot="command-input"]');
  if (notice) tag(search?.parentElement?.nextElementSibling, `${id}-notice`);
  const groups = command.querySelectorAll('[data-slot="command-group"]');
  const [create, ...branchGroups] = groups;
  tag(command.querySelector('[data-slot="command-empty"]'), `${id}-empty`);
  tag(create?.querySelector('[data-slot="command-item"]'), `${id}-create`);
  tag(create?.querySelector("input"), `${id}-new-name`);
  const controls = create?.querySelectorAll<HTMLButtonElement>("button");
  tag(controls?.[0], `${id}-confirm`);
  tag(controls?.[1], `${id}-cancel`);
  branchGroups.forEach((group, index) => {
    const section = ["recent", "local", "remote"][index + 3 - branchGroups.length];
    const heading = group.querySelector("[cmdk-group-heading]");
    tag(heading, `${id}-group-${heading?.textContent}`);
    const rows = group.querySelectorAll('[data-slot="command-item"]');
    for (const row of rows) {
      if (row.getAttribute("aria-disabled") === "true") {
        tag(row, `${id}-${section}-empty`);
        continue;
      }
      const branchLabel = section === "remote" ? row.firstElementChild : row.firstElementChild?.firstElementChild;
      const branch = branchLabel?.textContent;
      if (!branch) continue;
      const rowID = `${id}-${section}-${branch}`;
      tag(row, rowID);
      tag(branchLabel, `${rowID}-label`);
      if (section === "recent") tag(branchLabel.nextElementSibling?.querySelector("span"), `${rowID}-ahead`);
      if (section === "local") tag(branchLabel.nextElementSibling, `${rowID}-divergence`);
      if (section !== "remote" && props.currentBranch === branch) tag(row.lastElementChild, `${rowID}-current`);
    }
  });
}

function tagMobilePanel(panel: HTMLElement, state: PreviewState) {
  const { id, notice } = state;
  tag(panel, `${id}-panel`);
  const sheet = panel.firstElementChild;
  const header = sheet?.firstElementChild;
  const subheader = header?.nextElementSibling;
  tag(sheet, "panel-sheet");
  tag(header, "panel-header");
  tag(header?.querySelector("button"), "panel-close");
  tag(header?.querySelector("h2"), "panel-title");
  tag(subheader, "panel-subheader");
  tag(subheader?.firstElementChild, `${id}-search`);
  tag(subheader?.nextElementSibling, "panel-content");
  const list = subheader?.nextElementSibling?.querySelector(".pwa-overlay-scroll");
  if (notice) tag(list?.firstElementChild, `${id}-notice`);
  const sections = [...(list?.children ?? [])].slice(notice ? 1 : 0);
  sections.forEach((group, index) => {
    const section = ["recent", "local", "remote"][index + 3 - sections.length];
    for (const button of group.querySelectorAll("button")) {
      const label = button.firstElementChild;
      const branch = label?.textContent;
      if (!branch) continue;
      const rowID = `${id}-${section}-${branch}`;
      tag(button, rowID);
      tag(button.parentElement, `${rowID}-frame`);
    }
  });
}

function Preview({ state }: { state: PreviewState }) {
  const { id, x, y, width, direction, props, notice, createResult } = state;
  const { t } = useI18n();
  const frame = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const container = frame.current;
    const trigger = container?.querySelector<HTMLButtonElement>("button");
    const overlay = document.getElementById("mobile-overlay-root");
    if (!container || !trigger) return;
    tag(trigger, id);
    if (!props.defaultOpen) return;

    let searched = false;
    let clickedCreate = false;
    let enteredName = false;
    let submitted = false;
    const update = () => {
      if (props.isMobile) {
        const panel = overlay?.querySelector<HTMLElement>('[role="dialog"]');
        if (panel) tagMobilePanel(panel, state);
        return;
      }
      const popup = container.querySelector<HTMLElement>('[data-slot="dropdown-menu-content"]');
      if (!popup) return;
      tagDesktopPopup(popup, state);
      const search = popup.querySelector<HTMLInputElement>('[data-slot="command-input"]');
      if (!searched && props.defaultSearch && search) {
        searched = true;
        fill(search, props.defaultSearch);
      }
      if (props.defaultCreateBranchName === undefined) return;
      const create = popup.querySelector<HTMLElement>(`[data-testid="${id}-create"]`);
      if (create && !clickedCreate) {
        clickedCreate = true;
        create.click();
      }
      const name = popup.querySelector<HTMLInputElement>(`[data-testid="${id}-new-name"]`);
      if (name && !enteredName) {
        enteredName = true;
        fill(name, props.defaultCreateBranchName);
      }
      const confirm = popup.querySelector<HTMLButtonElement>(`[data-testid="${id}-confirm"]`);
      if (createResult && confirm && !confirm.disabled && !submitted) {
        submitted = true;
        confirm.click();
      }
    };
    const observer = new MutationObserver(update);
    observer.observe(props.isMobile && overlay ? overlay : container, { subtree: true, childList: true, attributes: true });
    trigger.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    trigger.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
    update();
    return () => observer.disconnect();
  }, [state, id, props, createResult]);

  return (
    <DirectionProvider direction={direction}>
      <div
        ref={frame}
        data-testid={`${id}-frame`}
        data-slot="dialog-content"
        dir={direction}
        style={{ position: "absolute", left: x, top: y, width, height: 28, display: "flex", alignItems: "center" }}
      >
        <BranchSelector
          {...props}
          switchBlockedNotice={notice ? t("gitView.branch.switchBlockedNotice") : null}
          onCheckout={() => undefined}
          onCreate={async () => {
            if (createResult === "reject") throw rejectedCreate;
            if (createResult === "pending") await new Promise<void>(() => undefined);
          }}
        />
      </div>
    </DirectionProvider>
  );
}

export function BranchSelectorFixture() {
  const [selected] = useState(() => new URLSearchParams(location.search).get("state") ?? undefined);
  const [states] = useState(() => branchSelectorPreview(selected));
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const previousSurface = window.__OPENCHAMBER_SURFACE__;
    window.__OPENCHAMBER_SURFACE__ = states.some(({ props }) => props.isMobile) ? "mobile" : "desktop";
    const originalFocus = HTMLElement.prototype.focus;
    if (!selected) {
      HTMLElement.prototype.focus = function (options) {
        if (!this.closest("[data-branch-selector-gallery]")) originalFocus.call(this, options);
      };
    }
    const originalFetch = window.fetch;
    window.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, location.href);
      if (!url.pathname.endsWith("/branch-push-status")) return originalFetch(input, init);
      const state = states.find(({ props }) => props.directory === url.searchParams.get("directory"));
      return Promise.resolve(Response.json({ counts: state?.counts ?? {} }));
    };
    for (const state of states) {
      for (const branch of [...(state.recent ?? [])].reverse()) rememberRecentBranch(state.props.directory, branch);
    }
    const ignoreFixtureRejection = (event: PromiseRejectionEvent) => {
      if (event.reason === rejectedCreate) event.preventDefault();
    };
    window.addEventListener("unhandledrejection", ignoreFixtureRejection);
    let live = true;
    void useI18nStore.getState().setLocale(selected ? "en" : "es").then(() => { if (live) setReady(true); });
    return () => {
      live = false;
      window.__OPENCHAMBER_SURFACE__ = previousSurface;
      HTMLElement.prototype.focus = originalFocus;
      window.fetch = originalFetch;
      window.removeEventListener("unhandledrejection", ignoreFixtureRejection);
    };
  }, [selected, states]);

  return (
    <I18nProvider>
      <div data-branch-selector-gallery className="relative h-[800px] w-[1280px] bg-background text-foreground">
        <div id="mobile-overlay-root" />
        {ready ? states.map(state => <Preview key={state.id} state={state} />) : null}
      </div>
    </I18nProvider>
  );
}
