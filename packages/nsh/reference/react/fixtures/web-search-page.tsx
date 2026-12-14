import { useLayoutEffect, useRef, useState } from "react";

import { WebSearchPage } from "@/components/sections/websearch/WebSearchPage";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { MachineCredentialLock } from "@/hooks/useMachineSettingsSupport";
import { useI18n } from "@/lib/i18n";
import { useEnterprisePolicyStore } from "@/stores/useEnterprisePolicyStore";
import { getWebSearchScopeKey, useWebSearchStore } from "@/stores/useWebSearchStore";

import { FIXTURE_SEARCH_URL, FIXTURE_WEB_SEARCH_KEY, storedFixtureCredential, WEB_SEARCH_ID, webSearchFixtureSnapshot, webSearchStates } from "../../../src/ui/web-search-page.states";
import type { WebSearchFixtureState } from "../../../src/ui/web-search-page.states";
import { LogoProviders } from "./openchamber-logo";

function Screen({ fixture }: { fixture: WebSearchFixtureState }) {
  const { t } = useI18n();
  const [ready, setReady] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const before = useWebSearchStore.getState();
    const policy = useEnterprisePolicyStore.getState();
    const scope = getWebSearchScopeKey();
    let snapshot = webSearchFixtureSnapshot(fixture, scope);
    let attempts = 0;
    const show = () => useWebSearchStore.setState({ state: { kind: "ready", snapshot } });
    useEnterprisePolicyStore.setState({ enterpriseMode: fixture.enterprise === true });
    useWebSearchStore.setState({
      state: { kind: "idle" },
      load: async () => {
        attempts += 1;
        if (fixture.load === "pending") useWebSearchStore.setState({ state: { kind: "loading", scope } });
        else if (attempts === 1 && fixture.load) useWebSearchStore.setState({ state: { kind: "failed", scope, needsUpdate: fixture.load === "needs-update" } });
        else show();
      },
      setSelection: async (selection) => {
        snapshot = { ...snapshot, selection };
        show();
        return true;
      },
      saveKey: async (provider, { key, answer }) => {
        const valid = provider === "form" ? key === "" && answer.url === FIXTURE_SEARCH_URL && answer.region === "europe" : key === FIXTURE_WEB_SEARCH_KEY;
        if (!valid) return false;
        snapshot = storedFixtureCredential(snapshot, provider, true);
        show();
        return true;
      },
      removeKey: async (provider) => {
        snapshot = storedFixtureCredential(snapshot, provider, false);
        show();
        return true;
      },
    });
    setReady(true);
    return () => {
      useWebSearchStore.setState(before);
      useEnterprisePolicyStore.setState(policy);
    };
  }, [fixture]);

  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const tag = () => {
      const buttons = new Map([
        [t("settings.webSearch.keys.save"), "save"], [t("settings.webSearch.keys.remove"), "remove"],
        [t("settings.webSearch.actions.retry"), "retry"], [t("settings.webSearch.detail.back"), "back"],
        [t("settings.webSearch.actions.use"), "use"], [t("settings.webSearch.option.default"), "mode-default"],
        [t("settings.webSearch.option.random"), "mode-random"], [t("settings.webSearch.option.off"), "mode-off"],
      ]);
      const providers = new Map(webSearchFixtureSnapshot(fixture, "").providers.concat(webSearchFixtureSnapshot(fixture, "").connectable).map((provider) => [provider.name, provider.id]));
      for (const button of node.querySelectorAll("button")) {
        const label = button.getAttribute("aria-label") || button.textContent?.trim() || "";
        const name = buttons.get(label);
        if (name) button.setAttribute("data-testid", `${WEB_SEARCH_ID}-${name}`);
        for (const [title, id] of providers) {
          if (Array.from(button.querySelectorAll("div")).some((element) => element.textContent === title)) button.setAttribute("data-testid", `${WEB_SEARCH_ID}-provider-${id}`);
        }
      }
      node.querySelector('input[type="password"]')?.setAttribute("data-testid", `${WEB_SEARCH_ID}-key`);
      node.querySelector('input[placeholder="Search URL"]')?.setAttribute("data-testid", `${WEB_SEARCH_ID}-field-url`);
      node.querySelector('input[placeholder="Region"]')?.setAttribute("data-testid", `${WEB_SEARCH_ID}-field-region`);
    };
    const observer = new MutationObserver(tag);
    observer.observe(node, { childList: true, subtree: true });
    tag();
    return () => observer.disconnect();
  }, [fixture, ready, t]);

  return <div data-testid={`${WEB_SEARCH_ID}-frame`} dir={fixture.rtl ? "rtl" : "ltr"} style={{ width: fixture.width ?? 720, height: 570 }}>
    <div ref={ref} data-testid={WEB_SEARCH_ID} style={{ height: "100%" }}>
      {ready ? <MachineCredentialLock.Provider value={fixture.machineLock ?? null}><WebSearchPage /></MachineCredentialLock.Provider> : null}
    </div>
  </div>;
}

function Fixture() {
  const { setLocale } = useI18n();
  const [fixture, setFixture] = useState(webSearchStates[0]);
  return <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
    <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
      {webSearchStates.map((state) => <Button key={state.id} data-testid={`${WEB_SEARCH_ID}-state-${state.id}`} size="xs" onClick={() => setFixture(state)}>{state.id}</Button>)}
      <Button data-testid={`${WEB_SEARCH_ID}-arabic`} size="xs" onClick={() => void setLocale("ar")}>العربية</Button>
    </div>
    <Screen key={fixture.id} fixture={fixture} />
  </div>;
}

export function WebSearchPageFixture() {
  return <LogoProviders><TooltipProvider><Fixture /></TooltipProvider></LogoProviders>;
}
