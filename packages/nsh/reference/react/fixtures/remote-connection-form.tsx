import { useCallback, useLayoutEffect, useMemo, useState } from "react";
import { z } from "zod";

import { RemoteConnectionForm } from "@/components/onboarding/RemoteConnectionForm";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { getDesktopBridge } from "@/lib/desktop";
import { I18nProvider, useI18nStore } from "@/lib/i18n";

import {
  bridgeError, connectionFormStatesFor, fixtureImportValue, latencyMs, probeError, prefix, savedHosts, withoutWriter,
  type RemoteConnectionFormState,
} from "../../../src/ui/remote-connection-form.states";
import { Tagger } from "./tag";

const selection = z.object({
  hosts: z.array(z.object({ id: z.string(), url: z.string() })),
  defaultHostId: z.string(),
});

function tag(root: HTMLElement, states: readonly RemoteConnectionFormState[]) {
  for (const { id } of states) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    const form = frame?.firstElementChild;
    const body = form?.firstElementChild;
    if (!body) continue;
    const set = (element: Element | null | undefined, part?: string) => {
      element?.setAttribute("data-testid", part ? `${id}-${part}` : id);
    };
    set(form);
    const heading = body.querySelector("h1");
    set(heading, "title");
    set(heading?.nextElementSibling, "description");
    const url = body.querySelector<HTMLInputElement>("input[type=url]");
    const link = body.querySelector("input:not([id])");
    const label = body.querySelector<HTMLInputElement>("input[type=text][id]");
    set(url, "url");
    set(label, "label");
    set(link, "link");
    for (const [input, part] of [[url, "url"], [label, "label"]] as const) {
      if (!input) continue;
      input.id = `${id}-${part}`;
      const caption = input.parentElement?.querySelector("label");
      if (caption) {
        caption.htmlFor = input.id;
        set(caption, `${part}-caption`);
      }
    }
    const top = [...body.children];
    const buttons = [...body.querySelectorAll<HTMLButtonElement>("button")];
    const panels = top.filter((el) => el.getAttribute("style")?.includes("--status-"));
    if (url) {
      const hasRecoveryActions = body.querySelector(".border-t") !== null;
      let index = buttons[0]?.parentElement?.children.length === 1 ? 1 : 0;
      if (index) set(buttons[0], "back");
      set(buttons[index++], "test");
      set(buttons[index++], "connect");
      if (hasRecoveryActions) {
        set(body.querySelector(".border-t")?.firstElementChild, "alternatives");
        set(buttons[index++], "choose");
        set(buttons[index], "local");
      }
      for (const panel of panels) {
        const isProbe = panel.classList.contains("space-y-3") || !panel.getAttribute("style")?.includes("--status-error");
        set(panel, isProbe ? "status" : "error");
        if (panel.classList.contains("space-y-3")) {
          set(panel.firstElementChild?.firstElementChild, "status-title");
          set(panel.firstElementChild?.lastElementChild, "status-message");
          set(panel.lastElementChild, "status-suggestion");
        }
      }
    } else {
      set(top.find((el) => el.classList.contains("text-sm") && el.getAttribute("class")?.includes("--status-error")), "error");
      if (link) {
        set(buttons[0], "back");
        set(buttons[1], "import");
      } else {
        const hostRows = buttons.slice(0, -2);
        for (const [index, button] of hostRows.entries()) set(button, `host-${savedHosts[index].id}`);
        const empty = body.querySelector(".py-4");
        set(empty, "empty");
        set(buttons.at(-2), "open-import");
        set(buttons.at(-1), "open-add");
      }
    }
    const popup = frame?.querySelector('[data-slot="dialog-content"]');
    if (popup) {
      set(popup, "confirm-popup");
      for (const part of ["header", "title", "description", "footer"]) {
        set(popup.querySelector(`[data-slot="dialog-${part}"]`), `confirm-${part === "description" ? "message" : part}`);
      }
      const actions = popup.querySelectorAll('[data-slot="dialog-footer"] button');
      set(actions[0], "confirm-decline");
      set(actions[1], "confirm-action");
    }
  }
}

function prime(frame: HTMLDivElement, state: RemoteConnectionFormState) {
  let stage = 0;
  const value = fixtureImportValue(state.importState);
  const observer = new MutationObserver(advance);
  const button = (part: string) => frame.querySelector<HTMLButtonElement>(`[data-testid="${state.id}-${part}"]`);
  function advance() {
    if (!state.importState) {
      const action = button(state.outcome === "saving" || state.outcome === "save-error" ? "connect" : "test");
      if (!action) return;
      observer.disconnect();
      action.click();
      return;
    }
    if (stage === 0) {
      const open = button("open-import");
      if (!open) return;
      stage = 1;
      open.click();
      return;
    }
    const input = frame.querySelector("input");
    if (!input) return;
    if (stage === 1) {
      stage = 2;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
    if (!["invalid", "failed", "testing"].includes(state.importState)) {
      observer.disconnect();
      return;
    }
    const submit = button("import");
    if (!submit || submit.disabled) return;
    observer.disconnect();
    submit.click();
  }
  observer.observe(frame, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-testid", "disabled"] });
  advance();
  return () => observer.disconnect();
}

function FormCase({ state }: { state: RemoteConnectionFormState }) {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (frame && (state.outcome || state.importState)) return prime(frame, state);
  }, [frame, state]);
  return (
    <div ref={setFrame} data-testid={`${state.id}-frame`} dir={state.direction} style={{ width: state.width, height: state.height }}>
      {frame ? <OverlayContainerContext.Provider value={frame}>
        <RemoteConnectionForm {...state.props} onBack={() => undefined} onConnect={() => undefined}
          onSwitchToLocal={state.switchToLocal ? () => undefined : undefined} />
      </OverlayContainerContext.Provider> : null}
    </div>
  );
}

function installHostFixture(states: readonly RemoteConnectionFormState[], saveError: string) {
  const initialReads = states.filter(({ props }) => props.showInstancePicker);
  const globals: Window & { __OPENCHAMBER_DESKTOP__?: ReturnType<typeof getDesktopBridge> } = window;
  const previous = globals.__OPENCHAMBER_DESKTOP__;
  const fetch = window.fetch;
  const pending = () => new Promise<never>(() => undefined);
  globals.__OPENCHAMBER_DESKTOP__ = {
    invoke: async (command, args) => {
      if (command === "desktop_hosts_get") {
        const state = initialReads.shift();
        if (state?.hosts === "failed") throw new Error(bridgeError);
        if (state?.hosts === "loading") return pending();
        return { hosts: !state || state.hosts === "saved" ? savedHosts : [] };
      }
      if (command === "desktop_host_probe") {
        const outcome = states.find(({ props }) => props.initialUrl === args?.url)?.outcome;
        if (outcome === "testing") return pending();
        if (outcome === "failed") throw new Error(probeError);
        return { status: !outcome || outcome === "saving" || outcome === "save-error" ? "ok" : outcome, latencyMs };
      }
      if (command === "desktop_hosts_set") {
        const input = selection.safeParse(args?.input);
        if (!input.success) return null;
        const target = input.data.hosts.find(({ id }) => id === input.data.defaultHostId)?.url;
        if (target === withoutWriter.props.initialUrl) throw new Error(saveError);
        if (target === "https://saving.example.test") return pending();
        if (target === "https://save-error.example.test") throw new Error(bridgeError);
      }
      return null;
    },
  };
  window.fetch = (input, init) => {
    const target = String(input);
    if (target.endsWith(".pairing.example.test/api/client-auth/pairing/redeem")) {
      if (target.startsWith("https://testing.")) return pending();
      if (target.startsWith("https://failed.")) return Promise.resolve(new Response(null, { status: 400 }));
      return Promise.resolve(Response.json({ clientToken: "sample" }));
    }
    return fetch(input, init);
  };
  return () => {
    globals.__OPENCHAMBER_DESKTOP__ = previous;
    window.fetch = fetch;
  };
}

export function RemoteConnectionFormFixture() {
  const params = new URLSearchParams(location.search);
  const unit = params.get("unit");
  const selected = params.get("case") ?? (unit === prefix ? null : unit);
  const language = params.get("locale") === "en" ? "en" : "ar";
  const states = useMemo(() => connectionFormStatesFor(selected), [selected]);
  const tagCases = useCallback((root: HTMLElement) => tag(root, states), [states]);
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    let active = true;
    const previous = useI18nStore.getState();
    let restore: (() => void) | undefined;
    void previous.setLocale(language).then(() => {
      if (!active) return;
      const { dictionary } = useI18nStore.getState();
      restore = installHostFixture(states, dictionary["onboarding.remoteConnection.errors.failedToSaveConnection"]);
      setReady(true);
    });
    return () => {
      active = false;
      restore?.();
      useI18nStore.setState({ locale: previous.locale, dictionary: previous.dictionary });
    };
  }, [language, states]);
  return (
    <I18nProvider>
      <div dir="ltr" style={{
        boxSizing: "border-box", display: "flex", flexWrap: "wrap", alignItems: "flex-start", gap: 12, padding: 16,
        width: selected ? (states[0]?.width ?? 512) + 32 : 1068,
      }}>
        {ready ? states.map((state) => <FormCase key={state.id} state={state} />) : null}
      </div>
      {ready ? <Tagger apply={tagCases} /> : null}
    </I18nProvider>
  );
}
