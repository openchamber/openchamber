import { useLayoutEffect, useState } from "react";

import { MobileWalkthroughScreen } from "@/apps/MobileWalkthroughScreen";
import { Button } from "@/components/ui/button";
import { RuntimeAPIProvider } from "@/contexts/RuntimeAPIProvider";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { useWalkthroughStore, walkthroughSourceKey } from "@/stores/useWalkthroughStore";

import { createWebAPIs } from "../../../../web/src/api";
import { mobileWalkthroughEntry, mobileWalkthroughScreenStates, mobileWalkthroughSubtitle, walkthroughMobileDirectory, walkthroughMobileTarget } from "../../../src/ui/mobile-walkthrough-screen.states";
import type { WalkthroughMobileState } from "../../../src/ui/mobile-walkthrough-screen.states";
import { PortalsInFixture } from "./portals";
import { Tag, Tagger } from "./tag";

const keyForEntry = () => JSON.stringify([getRuntimeKey(), walkthroughMobileDirectory, walkthroughSourceKey(walkthroughMobileTarget.source)]);

function Fixture() {
  const { t } = useI18n();
  const [result, setResult] = useState("");
  const [apis] = useState(createWebAPIs);
  const [selected, setSelected] = useState<WalkthroughMobileState>("ready");
  const [restore] = useState(() => {
    const { entries, load, cancel } = useWalkthroughStore.getState();
    useWalkthroughStore.setState({
      entries: { ...entries, [keyForEntry()]: mobileWalkthroughEntry("ready") },
      load: async () => { setResult("Retry requested"); },
      cancel: () => {
        useWalkthroughStore.setState({ entries: { [keyForEntry()]: mobileWalkthroughEntry("empty") } });
        setSelected("empty");
      },
    });
    return { entries, load, cancel };
  });
  useLayoutEffect(() => () => useWalkthroughStore.setState(restore), [restore]);
  const select = (id: WalkthroughMobileState) => {
    useWalkthroughStore.setState((state) => ({ entries: { ...state.entries, [keyForEntry()]: mobileWalkthroughEntry(id) } }));
    setSelected(id);
    setResult("");
  };
  const tag = (root: HTMLElement) => {
    const screen = root.querySelector('[data-testid="mobile-walkthrough"]');
    const header = screen?.querySelector("header");
    header?.setAttribute("data-testid", "mobile-walkthrough-header");
    header?.querySelector("p")?.setAttribute("data-testid", "mobile-walkthrough-subtitle");
    const labels = [
      ["back", t("header.actions.backAria")],
      ["more", t("walkthrough.options.moreAria")],
      ["previous", t("walkthrough.action.previous")],
      ["next", t("walkthrough.action.next")],
      ["step", t("walkthrough.toc.jumpAria")],
      ["filter", t("diffView.reviewed.unreviewedOnly")],
    ];
    for (const [id, label] of labels) {
      header?.querySelector(`[aria-label="${label}"]`)?.setAttribute("data-testid", `mobile-walkthrough-${id}`);
    }
    const toc = screen?.querySelector("nav");
    toc?.setAttribute("data-testid", "mobile-walkthrough-toc");
    const definitions = [["client", "Client state"], ["server", "Server state"]];
    for (const [id, title] of definitions) {
      [...(toc?.querySelectorAll("button") ?? [])].find((row) => row.textContent?.includes(title))
        ?.setAttribute("data-testid", `mobile-walkthrough-toc-stop-${id}`);
    }
    screen?.querySelector("[data-diff-virtual-root]")?.parentElement?.setAttribute("data-testid", "mobile-walkthrough-stream");
    const body = screen?.lastElementChild?.firstElementChild;
    if (selected === "blocked") {
      body?.setAttribute("data-testid", "mobile-walkthrough-blocked");
      body?.querySelector("button")?.setAttribute("data-testid", "mobile-walkthrough-blocked-retry");
    }
    if (selected === "stages") body?.setAttribute("data-testid", "mobile-walkthrough-stages");
    if (selected === "empty" || selected === "loading") body?.setAttribute("data-testid", "mobile-walkthrough-empty");
  };
  useLayoutEffect(() => {
    const tagPanel = () => {
      const panel = document.querySelector(`[role="dialog"][aria-label="${t("walkthrough.options.title")}"]`);
      if (!panel) return;
      panel.setAttribute("data-testid", "mobile-walkthrough-panel");
      panel.querySelector(`[aria-label="${t("dialog.common.actions.close")}"]`)?.setAttribute("data-testid", "panel-close");
      const toggle = [...panel.querySelectorAll("button")].find((button) => [
        t("walkthrough.action.collapseAllSteps"), t("walkthrough.action.expandAllSteps"),
      ].includes(button.textContent?.trim() ?? ""));
      toggle?.setAttribute("data-testid", "mobile-walkthrough-options-collapse");
    };
    const observer = new MutationObserver(tagPanel);
    observer.observe(document.body, { childList: true, subtree: true });
    tagPanel();
    return () => observer.disconnect();
  }, [t]);
  return (
    <RuntimeAPIProvider apis={apis}>
      <div className="flex w-[460px] flex-col gap-2 bg-background p-3">
        <div className="flex flex-wrap gap-1">
          {mobileWalkthroughScreenStates.map(({ id, label }) => (
            <Button key={id} data-testid={`mobile-walkthrough-state-${id}`} variant="ghost" size="xs" onClick={() => select(id)}>{label}</Button>
          ))}
        </div>
        <div data-testid={`mobile-walkthrough-frame-${selected}`} dir={selected === "rtl" ? "rtl" : "ltr"} style={{ width: selected === "rtl" ? 320 : 390, height: 540 }}>
          <Tag id="mobile-walkthrough">
            <MobileWalkthroughScreen
              directory={walkthroughMobileDirectory}
              target={walkthroughMobileTarget}
              revision="fixture"
              visible={false}
              subtitle={mobileWalkthroughSubtitle(selected)}
              onBack={() => setResult("Back to Changes")}
            />
          </Tag>
        </div>
        {result ? <span data-testid="mobile-walkthrough-result">{result}</span> : null}
        <Tagger apply={tag} />
        <PortalsInFixture />
      </div>
    </RuntimeAPIProvider>
  );
}

export function MobileWalkthroughScreenFixture() {
  return <I18nProvider><Fixture /></I18nProvider>;
}
