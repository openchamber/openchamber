import { useLayoutEffect, useRef } from "react";
import { z } from "zod";

import { ReceivedPageFrame } from "@/components/chat/sharePages/received/ReceivedPageFrame";
import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { ThemeSystemContext } from "@/contexts/theme-system-context";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import type { JsonValue } from "@/lib/opencode/model";
import { getDefaultTheme } from "@/lib/theme/themes";

import { answeredPage, frameId, pick, receivedPageFrameStates } from "../../../src/ui/received-page-frame.states";
import type { ReceivedPageFrameState } from "../../../src/ui/received-page-frame.states";
import { Tagger } from "./tag";

const ignore = () => undefined;
const params = new URLSearchParams(location.search);
const currentTheme = getDefaultTheme(params.get("scheme") === "dark");
const answerBody = z.object({ data: z.json(), summary: z.string() });

function tagParts(root: HTMLElement) {
  for (const { id } of receivedPageFrameStates) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    frame?.firstElementChild?.setAttribute("data-testid", id);
    frame?.querySelector("iframe")?.setAttribute("data-testid", `${id}-page`);
    const draft = frame?.querySelector("iframe + div");
    draft?.setAttribute("data-testid", `${id}-draft`);
    draft?.firstElementChild?.setAttribute("data-testid", `${id}-draft-label`);
    const [send, edit] = Array.from(draft?.querySelectorAll("button") ?? []);
    send?.setAttribute("data-testid", `${id}-send`);
    edit?.setAttribute("data-testid", `${id}-edit`);
    send?.querySelector('[aria-hidden="true"]')?.setAttribute("data-testid", `${id}-posting`);
  }
  const popup = root.querySelector('[data-slot="dialog-content"]');
  const prefix = `${frameId("open")}-confirm`;
  popup?.setAttribute("data-testid", `${prefix}-popup`);
  const [cancel, send] = Array.from(popup?.querySelectorAll('[data-slot="dialog-footer"] button') ?? []);
  cancel?.setAttribute("data-testid", `${prefix}-decline`);
  send?.setAttribute("data-testid", `${prefix}-action`);
}

function PageCase({ state }: { state: ReceivedPageFrameState }) {
  const { id, width, height, direction, props, draft } = state;
  const { t } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const submit = (data: JsonValue) => {
    const source = box.current?.querySelector("iframe")?.contentWindow;
    if (source) window.dispatchEvent(new MessageEvent("message", { source, data }));
  };
  useLayoutEffect(() => {
    const frame = box.current?.querySelector("iframe");
    if (!frame || !draft) return;
    const onLoad = () => queueMicrotask(() => submit(draft));
    frame.addEventListener("load", onLoad, { once: true });
    return () => frame.removeEventListener("load", onLoad);
  }, [draft]);

  return (
    <div dir={direction} style={{ width, flexShrink: 0 }}>
      {state.driver ? (
        <div style={{ display: "flex", gap: 6 }}>
          <Button size="sm" data-testid={`${id}-unverified`} onClick={() => submit({ ...pick, verified: false })}>{t("chat.sharedPage.confirm.send")}</Button>
          <Button size="sm" data-testid={`${id}-verified`} onClick={() => submit(pick)}>{t("chat.sharedPage.draft.send")}</Button>
        </div>
      ) : null}
      <div ref={box} data-testid={`${id}-frame`} style={{ width, height }}>
        <ReceivedPageFrame {...props} onAnswered={ignore} />
      </div>
    </div>
  );
}

export function ReceivedPageFrameFixture() {
  const localized = params.get("frameLocale") === "ar";
  const locale = useI18nStore((state) => state.locale);
  useLayoutEffect(() => {
    if (localized) void useI18nStore.getState().setLocale("ar");
    const fetch = window.fetch;
    window.fetch = async (input, init) => {
      const path = input instanceof Request ? input.url : new URL(input, location.href).pathname;
      const receivedId = /\/api\/openchamber\/received-pages\/([^/]+)\/answer$/.exec(path)?.[1];
      const state = receivedPageFrameStates.find((item) => item.props.receivedId === receivedId);
      if (!state || init?.method !== "POST") return fetch(input, init);
      const body = z.string().safeParse(init.body);
      if (!body.success) return fetch(input, init);
      const answer = answerBody.parse(JSON.parse(body.data));
      if (receivedId === "form") {
        return new Promise<Response>((resolve) => {
          window.addEventListener("received-page-frame:finish", () => resolve(Response.json(answeredPage(state, answer))), { once: true });
        });
      }
      return Response.json(answeredPage(state, answer));
    };
    return () => { window.fetch = fetch; };
  }, [localized]);

  const states = receivedPageFrameStates.filter(({ id }) => !params.has("frameCase") || id === params.get("frameCase"));
  return (
    <I18nProvider>
      <ThemeSystemContext.Provider value={{
        currentTheme, availableThemes: [currentTheme], customThemeIds: [], customThemesLoading: false,
        isSystemPreference: false, themeMode: currentTheme.metadata.variant,
        lightThemeId: getDefaultTheme(false).metadata.id, darkThemeId: getDefaultTheme(true).metadata.id,
        setTheme: ignore, setSystemPreference: ignore, setThemeMode: ignore, setLightThemePreference: ignore, setDarkThemePreference: ignore,
        reloadCustomThemes: async () => undefined, deleteImportedTheme: async () => undefined, importTheme: async () => currentTheme,
      }}>
        <OverlayContainerContext.Provider value={document.getElementById("fixture")}>
          <div dir="ltr" style={{ width: 1224, display: "flex", flexWrap: "wrap", alignItems: "flex-start", gap: 12, padding: 16 }}>
            {!localized || locale === "ar" ? states.map((state) => <PageCase key={state.id} state={state} />) : null}
          </div>
          <Tagger apply={tagParts} />
        </OverlayContainerContext.Provider>
      </ThemeSystemContext.Provider>
    </I18nProvider>
  );
}
