import React from "react";

import { CompatibleVoiceField } from "@/components/sections/openchamber/CompatibleVoiceField";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { dict as en } from "@/lib/i18n/messages/en";
import { dict as uk } from "@/lib/i18n/messages/uk";
import { useConfigStore } from "@/stores/useConfigStore";

import {
  compatibleVoiceFieldRows,
  compatibleVoiceFieldStates,
  retryResult,
  SAVED_VOICE,
  SHORT_VOICES,
  VOICE_FIELD_URL,
} from "../../../src/ui/compatible-voice-field.states";
import { PortalsInFixture } from "./portals";

const requested = compatibleVoiceFieldStates.filter(({ result }) => result.kind !== "uncommitted");
const tag = (node: Element | null | undefined, id: string) => node?.setAttribute("data-testid", id);

function ObserveFixture({ apply }: { apply: (root: HTMLElement) => void }) {
  React.useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;
    const observer = new MutationObserver(() => apply(root));
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-expanded", "data-closed"] });
    apply(root);
    return () => observer.disconnect();
  }, [apply]);
  return null;
}

function Controls({ release, retry }: { release: (id: string) => void; retry: (id: string) => void }) {
  const { t } = useI18n();
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      {compatibleVoiceFieldRows.map((row) => (
        <div key={row[0].id} style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
          {row.map(({ id, result, width, direction }) => (
            <div key={id} style={{ width: 384, display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
              <div
                dir={direction}
                data-testid={`${id}-frame`}
                style={{ width }}
                onFocusCapture={(event) => {
                  if (result.kind === "late-on-focus" && !event.currentTarget.contains(event.relatedTarget)) release(id);
                }}
                onBlurCapture={(event) => {
                  if (result.kind === "late-on-blur" && !event.currentTarget.contains(event.relatedTarget)) release(id);
                }}
                onClickCapture={(event) => {
                  if (event.target instanceof Element && event.target.closest('[role="status"] button')) retry(id);
                }}
              >
                <CompatibleVoiceField committedUrl={result.kind === "uncommitted" ? "" : VOICE_FIELD_URL} keyRevision={0}>{null}</CompatibleVoiceField>
              </div>
              {id === "compatible-voice-field-narrow" ? (
                <Button data-testid="compatible-voice-field-translate" size="sm" onClick={() => useI18nStore.setState({ locale: "uk", dictionary: uk })}>
                  {t("common.language.ukrainian")}
                </Button>
              ) : null}
            </div>
          ))}
        </div>
      ))}
      <ObserveFixture apply={(root) => {
        for (const { id } of compatibleVoiceFieldStates) {
          const field = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
          tag(field, id);
          tag(field?.querySelector('input[type="text"]:not([data-slot])'), `${id}-input`);
          const status = field?.querySelector('[role="status"]');
          tag(status, `${id}-status`);
          tag(status?.querySelector("button"), `${id}-action`);
          const info = field?.querySelector('[data-slot="tooltip-trigger"]');
          tag(info, `${id}-info`);
          const short = field?.querySelector('[data-slot="select-trigger"]');
          const long = field?.querySelector('[data-slot="dropdown-menu-trigger"]');
          tag(short, `${id}-select`);
          tag(long, `${id}-long`);
          if (info?.getAttribute("aria-expanded") === "true") {
            tag(document.querySelector('[data-slot="tooltip-content"]'), `${id}-hint`);
          }
          if (short?.getAttribute("aria-expanded") === "true") {
            const menu = document.querySelector('[data-slot="select-content"]:not([data-closed])');
            for (const option of menu?.querySelectorAll('[data-slot="select-item"]') ?? []) {
              const value = option.textContent === t("settings.voice.page.field.voiceCustom") ? "custom" : `voice:${option.textContent}`;
              tag(option, `${id}-select-item-${value}`);
            }
          }
          if (long?.getAttribute("aria-expanded") === "true") {
            const menu = document.querySelector('[data-slot="dropdown-menu-content"]:not([data-closed])');
            tag(menu?.querySelector('[data-slot="command-input"]'), `${id}-long-search`);
            for (const option of menu?.querySelectorAll('[data-slot="command-item"]') ?? []) {
              const value = option.getAttribute("data-value");
              if (value) tag(option, `${id}-long-item-${value}`);
            }
          }
        }
      }} />
      <PortalsInFixture />
    </div>
  );
}

function voiceFixtureTransport() {
  const pending = new Map<string, (response: Response) => void>();
  const released = new Set<string>();
  const retried = new Set<string>();
  let request = 0;
  return {
    release(id: string) {
      released.add(id);
      pending.get(id)?.(Response.json({ voices: SHORT_VOICES }));
      pending.delete(id);
    },
    retry(id: string) {
      retried.add(id);
    },
    install() {
      const fetch = globalThis.fetch;
      globalThis.fetch = async (input, init) => {
        const path = new URL(input instanceof Request ? input.url : String(input), location.href).pathname;
        if (path === "/api/tts/voices/approval") return Response.json({ approval: "added" });
        if (path !== "/api/tts/voices") return fetch(input, init);
        const { id, result } = requested[request++ % requested.length];
        if (result.kind === "failed") return retried.has(id)
          ? Response.json({ voices: retryResult(result.code) })
          : Response.json({ code: result.code, keyId: result.code === "key_not_sent" ? "fixture-key-id" : undefined }, { status: 502 });
        if (result.kind === "listed") return Response.json({ voices: result.voices });
        if (result.kind === "empty") return Response.json({ voices: [] });
        if (released.has(id)) return Response.json({ voices: SHORT_VOICES });
        return new Promise<Response>((resolve) => { pending.set(id, resolve); });
      };
      return () => { globalThis.fetch = fetch; };
    },
  };
}

export function CompatibleVoiceFieldFixture() {
  const [transport] = React.useState(voiceFixtureTransport);
  const [ready, setReady] = React.useState(false);
  React.useLayoutEffect(() => {
    const restoreFetch = transport.install();
    const config = useConfigStore.getState();
    const language = useI18nStore.getState();
    useConfigStore.setState({
      openaiCompatibleUrl: VOICE_FIELD_URL,
      openaiCompatibleVoice: SAVED_VOICE,
      openaiCompatibleKeyProvider: undefined,
      refreshVoiceApiKeys: async () => {},
    });
    useI18nStore.setState({ locale: "en", dictionary: en });
    setReady(true);
    return () => {
      restoreFetch();
      useConfigStore.setState(config);
      useI18nStore.setState(language);
    };
  }, [transport]);
  return ready ? (
    <I18nProvider>
      <TooltipProvider>
        <Controls release={transport.release} retry={transport.retry} />
      </TooltipProvider>
    </I18nProvider>
  ) : null;
}
