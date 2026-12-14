import { useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";

import { MobileConnectionDebugPanel } from "@/apps/MobileConnectionDebugPanel";
import { getMobileConnectDebugEntries, recordMobileConnectDebug } from "@/apps/mobileConnectionDebug";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as french } from "@/lib/i18n/messages/fr";

import {
  laterDebugEntry,
  mobileConnectionDebugPanelLocale,
  mobileConnectionDebugPanelStates,
  type DebugEntry,
  type MobileConnectionDebugPanelState,
} from "../../../src/ui/mobile-connection-debug-panel.states";

function captureDebugLog(): DebugEntry[] {
  const push = Array.prototype.push;
  let log: DebugEntry[] | undefined;
  Array.prototype.push = function (this: DebugEntry[], ...items: DebugEntry[]) {
    log = this;
    return push.apply(this, items);
  };
  try {
    recordMobileConnectDebug("fixture:seed", "");
  } finally {
    Array.prototype.push = push;
  }
  if (!log) throw new Error("The connection log did not record the fixture entry");
  return log;
}

function PanelFrame({
  state, log, setCopyFails,
}: {
  state: MobileConnectionDebugPanelState;
  log: DebugEntry[];
  setCopyFails: (fails: boolean) => void;
}) {
  const { id, width, height, direction, entries, safeAreaInsets, copyFails } = state;
  const root = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(() => {
    log.splice(0, log.length, ...entries);
    return true;
  });
  const frameStyle: CSSProperties & Record<`--${string}`, string> = {
    width, height, transform: "translateZ(0)",
    "--safe-area-inset-top": `${safeAreaInsets?.top ?? 0}px`,
    "--safe-area-inset-bottom": `${safeAreaInsets?.bottom ?? 0}px`,
  };

  useLayoutEffect(() => {
    const panel = root.current?.firstElementChild;
    if (!panel) return;
    const copy = panel.querySelector("button");
    const icon = copy?.querySelector("svg");
    const tagIcon = () => {
      const copied = icon?.querySelector("use")?.getAttribute("href") === "#oc-check";
      icon?.setAttribute("data-testid", `${id}-${copied ? "copied-icon" : "copy-icon"}`);
    };
    panel.setAttribute("data-testid", id);
    panel.firstElementChild?.setAttribute("data-testid", `${id}-header`);
    panel.querySelector("h2")?.setAttribute("data-testid", `${id}-title`);
    panel.querySelector(".overlay-scrollbar-wrapper")?.setAttribute("data-testid", `${id}-scroll`);
    panel.querySelector(".overlay-scrollbar-target")?.setAttribute("data-testid", `${id}-scroll-target`);
    panel.querySelector("pre")?.setAttribute("data-testid", `${id}-log`);
    panel.querySelector("p")?.setAttribute("data-testid", `${id}-empty-text`);
    copy?.setAttribute("data-testid", `${id}-copy`);
    panel.querySelector("button[aria-label]")?.setAttribute("data-testid", `${id}-close`);
    tagIcon();
    const observer = new MutationObserver(tagIcon);
    if (icon) observer.observe(icon, { childList: true, subtree: true, attributes: true, attributeFilter: ["href"] });
    return () => observer.disconnect();
  }, [id, open]);

  return (
    <div
      ref={root}
      dir={direction}
      data-testid={`${id}-frame`}
      style={frameStyle}
      onClickCapture={() => {
        log.splice(0, log.length, ...entries, laterDebugEntry);
        setCopyFails(copyFails === true);
      }}
    >
      {open ? <MobileConnectionDebugPanel onClose={() => setOpen(false)} /> : null}
    </div>
  );
}

export function MobileConnectionDebugPanelFixture() {
  const [log, setLog] = useState<DebugEntry[]>();
  const copyFails = useRef(false);
  useLayoutEffect(() => {
    const previousLocale = useI18nStore.getState();
    useI18nStore.setState({ locale: mobileConnectionDebugPanelLocale, dictionary: french });
    const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    const execCommand = document.execCommand;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async () => {
          if (copyFails.current) throw new Error("Clipboard unavailable");
        },
      },
    });
    document.execCommand = () => false;
    const previousLog = getMobileConnectDebugEntries();
    const entries = captureDebugLog();
    setLog(entries);
    return () => {
      entries.splice(0, entries.length, ...previousLog);
      useI18nStore.setState(previousLocale);
      if (clipboard) Object.defineProperty(navigator, "clipboard", clipboard);
      else Reflect.deleteProperty(navigator, "clipboard");
      document.execCommand = execCommand;
    };
  }, []);

  const params = new URLSearchParams(location.search);
  const selected = params.get("case") ?? params.get("state");
  if (!log) return null;
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {mobileConnectionDebugPanelStates.filter(({ id }) => !selected || id === selected).map((state) => (
          <PanelFrame key={state.id} state={state} log={log} setCopyFails={(fails) => { copyFails.current = fails; }} />
        ))}
      </div>
    </I18nProvider>
  );
}
