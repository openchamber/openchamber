import { useLayoutEffect, useState } from "react";

import { DesktopConnectionRecovery } from "@/components/onboarding/DesktopConnectionRecovery";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";

import { desktopConnectionRecoveryColumns, desktopConnectionRecoveryStates, desktopRecoveryID } from "../../../src/ui/desktop-connection-recovery.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id } of desktopConnectionRecoveryStates) {
    const recovery = root.querySelector(`[data-testid="${id}-frame"] > div`);
    if (!recovery) continue;
    recovery.setAttribute("data-testid", id);
    const content = recovery.firstElementChild;
    const title = content?.querySelector("h1");
    title?.setAttribute("data-testid", `${id}-title`);
    title?.previousElementSibling?.setAttribute("data-testid", `${id}-badge`);
    title?.nextElementSibling?.setAttribute("data-testid", `${id}-description`);
    const header = content?.firstElementChild;
    const address = header?.nextElementSibling;
    if (address && address !== content?.lastElementChild) {
      address.setAttribute("data-testid", `${id}-address`);
      address.firstElementChild?.setAttribute("data-testid", `${id}-address-label`);
      address.lastElementChild?.setAttribute("data-testid", `${id}-address-value`);
    }
    const actions = content?.lastElementChild;
    actions?.querySelector(":scope > p")?.setAttribute("data-testid", `${id}-updating-hint`);
    const command = actions?.querySelector(":scope > div > code");
    if (command) {
      const instructions = command.previousElementSibling;
      const failure = command.parentElement?.firstElementChild;
      const detail = failure?.nextElementSibling;
      failure?.setAttribute("data-testid", `${id}-failure`);
      if (detail !== instructions) detail?.setAttribute("data-testid", `${id}-failure-detail`);
      instructions?.setAttribute("data-testid", `${id}-failure-instructions`);
      command.setAttribute("data-testid", `${id}-failure-command`);
    }
    for (const button of actions?.querySelectorAll("button") ?? []) {
      const icon = button.querySelector("use")?.getAttribute("href");
      const action = icon === "#oc-refresh" ? "retry"
        : icon === "#oc-macbook" ? "local"
          : icon === "#oc-server" ? "remote" : "update";
      button.setAttribute("data-testid", `${id}-${action}`);
    }
  }
}

function Frame({ state }: { state: (typeof desktopConnectionRecoveryStates)[number] }) {
  const { id, width, height, direction, actions, props } = state;
  const [retrying, setRetrying] = useState(props.isRetrying);
  const [update, setUpdate] = useState(props.serverUpdate);
  const has = (action: (typeof actions)[number]) => actions.includes(action);

  return (
    <div data-testid={`${id}-frame`} dir={direction} style={{ width, height, flexShrink: 0 }}>
      <DesktopConnectionRecovery
        {...props}
        isRetrying={retrying}
        serverUpdate={update}
        onRetry={has("retry") ? () => setRetrying(true) : undefined}
        onUpdateServer={has("update") ? () => setUpdate({ kind: "updating" }) : undefined}
        onUseLocal={has("local") ? () => undefined : undefined}
        onUseRemote={has("remote") ? () => undefined : undefined}
      />
    </div>
  );
}

function Matrix() {
  const selected = new URLSearchParams(location.search).get("case");
  const translated = selected === desktopRecoveryID("rtl");
  const locale = useI18nStore((state) => state.locale);
  useLayoutEffect(() => {
    if (!translated) return;
    const previous = useI18nStore.getState();
    useI18nStore.setState({ locale: "ar", dictionary: arabic });
    return () => useI18nStore.setState(previous);
  }, [translated]);
  if (translated && locale !== "ar") return null;
  return (
    <div dir="ltr" style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: 16 }}>
      {desktopConnectionRecoveryColumns.map((column) => {
        const visible = column.filter(({ id }) => !selected || selected === id);
        return visible.length > 0 ? (
          <div key={column[0].id} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 }}>
            {visible.map((state) => <Frame key={state.id} state={state} />)}
          </div>
        ) : null;
      })}
      <Tagger apply={tag} />
    </div>
  );
}

export function DesktopConnectionRecoveryFixture() {
  return <I18nProvider><Matrix /></I18nProvider>;
}
