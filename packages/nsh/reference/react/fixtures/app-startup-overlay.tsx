import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { AppStartupOverlay } from "@/components/ui/AppStartupOverlay";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";

import {
  appStartupOverlayStates, STARTUP_FRAME_HEIGHT, startupTimeline,
} from "../../../src/ui/app-startup-overlay.states";
import { Tagger } from "./tag";

function tagOverlay(frame: Element, id: string) {
  const overlay = frame.querySelector(".fixed");
  overlay?.setAttribute("data-testid", id);
  overlay?.querySelector("svg")?.setAttribute("data-testid", `${id}-logo`);
  overlay?.querySelector('[role="status"]')?.setAttribute("data-testid", `${id}-slow`);
}

function StartupMatrix({ state }: { state?: string }) {
  const states = appStartupOverlayStates.filter(({ id }) => !state || state === id);
  const slowStates = states.filter(({ slow }) => slow);
  const frames = useRef<HTMLDivElement>(null);
  const [settled, setSettled] = useState(slowStates.length === 0);

  useLayoutEffect(() => {
    const root = frames.current;
    if (!root || settled) return;
    const check = () => {
      if (slowStates.every(({ id }) => root.querySelector(`[data-startup-frame="${id}"] [role="status"]`))) {
        setSettled(true);
      }
    };
    const observer = new MutationObserver(check);
    observer.observe(root, { childList: true, subtree: true });
    check();
    return () => observer.disconnect();
  }, [settled, slowStates]);

  return (
    <div ref={frames} dir="ltr" className="flex items-start gap-3 p-4">
      {states.map(({ id, width, direction, slow, props }) => (
        <div
          key={id}
          dir={direction}
          data-startup-frame={id}
          data-testid={settled ? `${id}-frame` : undefined}
          className="relative shrink-0 overflow-hidden"
          style={{ width, height: STARTUP_FRAME_HEIGHT, transform: "translateZ(0)" }}
        >
          {slow || props.ready || settled ? <AppStartupOverlay {...props} /> : null}
        </div>
      ))}
      {settled ? (
        <Tagger apply={(root) => {
          for (const { id } of states) {
            const frame = root.querySelector(`[data-startup-frame="${id}"]`);
            if (frame) tagOverlay(frame, id);
          }
        }} />
      ) : null}
    </div>
  );
}

function StartupTimelineFixture() {
  const { t } = useI18n();
  const [ready, setReady] = useState(false);
  const [pressed, setPressed] = useState(false);
  const [captureReady, setCaptureReady] = useState(false);
  useEffect(() => {
    const toggle = (event: KeyboardEvent) => {
      if (event.key === startupTimeline.toggleReady) setReady((previous) => !previous);
    };
    document.addEventListener("keydown", toggle);
    return () => document.removeEventListener("keydown", toggle);
  }, []);
  useEffect(() => {
    if (!pressed) return;
    const timer = setTimeout(() => setCaptureReady(true), startupTimeline.captureAfterFade);
    return () => clearTimeout(timer);
  }, [pressed]);

  return (
    <div dir="ltr" className="p-4">
      <div data-startup-timeline className="relative flex items-center justify-center" style={{ width: 252, height: STARTUP_FRAME_HEIGHT, transform: "translateZ(0)" }}>
        <button
          type="button"
          aria-label={t("gitView.operation.continue")}
          data-testid={startupTimeline.underlay}
          className="h-8 w-24"
          onClick={() => setPressed(true)}
        />
        {captureReady ? <div data-testid={startupTimeline.pressed} className="absolute bottom-0 size-1" /> : null}
        <AppStartupOverlay ready={ready} />
        <Tagger apply={(root) => {
          const frame = root.querySelector("[data-startup-timeline]");
          if (frame) tagOverlay(frame, startupTimeline.state);
        }} />
      </div>
    </div>
  );
}

export function AppStartupOverlayFixture() {
  const state = new URLSearchParams(location.search).get("state") ?? undefined;
  const timeline = state === startupTimeline.state;
  const [localized, setLocalized] = useState(timeline);
  useLayoutEffect(() => {
    if (timeline) return;
    const { locale, dictionary } = useI18nStore.getState();
    useI18nStore.setState({ locale: "ar", dictionary: arabic });
    setLocalized(true);
    return () => useI18nStore.setState({ locale, dictionary });
  }, [timeline]);

  return (
    <I18nProvider>
      {localized ? (timeline ? <StartupTimelineFixture /> : <StartupMatrix state={state} />) : null}
    </I18nProvider>
  );
}
