import { useLayoutEffect } from "react";

import { InstanceServiceUrls } from "@/components/sections/openchamber/InstanceServiceUrls";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { instanceServiceUrlsStates } from "../../../src/ui/instance-service-urls.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  const frames = instanceServiceUrlsStates.map(({ id, props }) => {
    const frame = root.querySelector(`[data-instance-service-urls-frame="${id}"]`);
    const keys = [props.info?.port != null ? "application" : null, props.info?.tunnelUrl ? "tunnel" : null].filter(Boolean);
    return { id, frame, keys, buttons: [...frame?.querySelectorAll("button") ?? []] };
  });
  if (frames.some(({ buttons, keys }) => buttons.length !== keys.length)) return;

  for (const { id, frame, keys, buttons } of frames) {
    frame?.setAttribute("data-testid", `${id}-frame`);
    buttons[0]?.parentElement?.setAttribute("data-testid", id);
    buttons.forEach((button, index) => {
      const linkID = `${id}-${keys[index]}`;
      button.setAttribute("data-testid", linkID);
      button.querySelector(":scope > span")?.setAttribute("data-testid", `${linkID}-url`);
      button.querySelector(":scope > svg")?.setAttribute("data-testid", `${linkID}-icon`);
    });
  }
}

function Frames() {
  const { t } = useI18n();
  useLayoutEffect(() => {
    const fetch = window.fetch;
    const open = window.open;
    const requests = instanceServiceUrlsStates.values();
    window.fetch = async (input, init) => {
      const url = input instanceof Request ? input.url : input;
      if (new URL(url, window.location.href).pathname !== "/api/system/info") {
        return fetch.call(window, input, init);
      }

      const state = requests.next().value;
      if (!state) throw new Error("Unexpected instance service info request");
      const { props, response } = state;
      if (response === "pending") {
        return new Promise<Response>((_, reject) => {
          const signal = init?.signal;
          if (signal?.aborted) reject(signal.reason);
          else signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
        });
      }
      if (response === "network-error") throw new TypeError("Network error");
      return new Response(response?.body ?? JSON.stringify(props.info), {
        status: response?.status ?? 200,
        headers: { "Content-Type": "application/json" },
      });
    };
    window.open = () => null;
    return () => {
      window.fetch = fetch;
      window.open = open;
    };
  }, []);

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      <Tagger apply={tag} />
      {instanceServiceUrlsStates.map(({ id, width, direction, props, translatedLabel }) => (
        <div key={id} dir={direction} data-instance-service-urls-frame={id} style={{ width, minHeight: 1 }}>
          <InstanceServiceUrls label={translatedLabel ? t("settings.openchamber.about.field.instanceUrls") : props.label} />
        </div>
      ))}
    </div>
  );
}

export function InstanceServiceUrlsFixture() {
  return (
    <I18nProvider>
      <Frames />
    </I18nProvider>
  );
}
