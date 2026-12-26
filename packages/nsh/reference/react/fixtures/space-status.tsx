import { useLayoutEffect, useState } from "react";

import { SpaceStatusLines, SpaceStatusMark } from "@/components/session/spaces/SpaceStatus";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useSpacesStore } from "@/lib/spaces/spaces-store";
import { useConfigStore } from "@/stores/useConfigStore";

import { spaceStatusCatalog, spaceStatusColumns, spaceStatusStates } from "../../../src/ui/space-status.states";
import { Tagger } from "./tag";

function tagStatuses(root: HTMLElement) {
  for (const { id } of spaceStatusStates) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    const lines = frame?.querySelector(":scope > div[data-lines] > div");
    lines?.setAttribute("data-testid", id);
    const mark = frame?.querySelector(":scope > div[data-mark] > span");
    mark?.setAttribute("data-testid", `${id}-mark`);
    Array.from(lines?.children ?? []).forEach((row, index) => {
      const rowId = `${id}-row-${index}`;
      row.setAttribute("data-testid", rowId);
      row.querySelector("button")?.setAttribute("data-testid", `${rowId}-action`);
    });
  }
}

function StatusCase({ state }: { state: typeof spaceStatusStates[number] }) {
  const { id, width, direction, props } = state;
  const [acted, setActed] = useState(false);
  return (
    <div data-testid={`${id}-frame`} dir={direction} style={{ position: "relative", width, display: "flex", flexDirection: "column", gap: 6 }}>
      <div data-lines="" style={{ display: "contents" }}>
        <SpaceStatusLines spaceId={props.spaceId} className={props.className} hideStopped={props.hideStopped} onAction={() => setActed(true)} />
      </div>
      <div data-mark="" style={{ display: "flex", alignItems: "center", alignSelf: "start" }}>
        <SpaceStatusMark spaceId={props.spaceId} />
      </div>
      {acted ? <div data-testid={`${id}-handled`} style={{ position: "absolute", top: 0, insetInlineEnd: 0, width: 1, height: 1 }} /> : null}
    </div>
  );
}

function Gallery({ arabic }: { arabic: boolean }) {
  const { locale, setLocale } = useI18n();
  useLayoutEffect(() => {
    setLocale(arabic ? "ar" : "en");
  }, [arabic, setLocale]);
  const selectedId = new URLSearchParams(location.search).get("state");
  const selected = spaceStatusStates.find(({ id }) => id === selectedId);
  const columns = selected ? [[selected]] : spaceStatusColumns;
  if (locale !== (arabic ? "ar" : "en")) return null;
  return (
    <div style={{ display: "inline-flex", alignItems: "flex-start", gap: 12, padding: 16 }} dir="ltr">
      <Tagger apply={tagStatuses} />
      {columns.map((column) => (
        <div key={column[0]?.id} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8 }}>
          {column.map((state) => <StatusCase key={state.id} state={state} />)}
        </div>
      ))}
    </div>
  );
}

export function SpaceStatusLinesFixture() {
  const [ready, setReady] = useState(false);
  const arabic = new URLSearchParams(location.search).get("locale") === "ar";
  useLayoutEffect(() => {
    const journey = new Map(spaceStatusStates.flatMap(({ props }) => props.entry ? [[props.spaceId, props.entry]] : []));
    const spaces = new Map(spaceStatusStates.flatMap(({ props }) => props.mark ? [[props.spaceId, props.mark]] : []));
    const actions = new Map(spaceStatusStates.flatMap(({ props }) => props.action ? [[props.spaceId, props.action]] : []));
    useSpacesStore.setState({ journey, spaces, actions });
    const keepCatalog = () => {
      if (useConfigStore.getState().providers !== spaceStatusCatalog) useConfigStore.setState({ providers: spaceStatusCatalog });
    };
    keepCatalog();
    const releaseCatalog = useConfigStore.subscribe(keepCatalog);
    const fetchOutsideFixture = globalThis.fetch;
    globalThis.fetch = (input, init) => {
      const path = new URL(input instanceof Request ? input.url : String(input), location.href).pathname;
      if (path.startsWith("/api/openchamber/spaces")) return new Promise<Response>(() => {});
      return fetchOutsideFixture(input, init);
    };
    setReady(true);
    return () => { releaseCatalog(); globalThis.fetch = fetchOutsideFixture; };
  }, []);
  return ready ? <I18nProvider><Gallery arabic={arabic} /></I18nProvider> : null;
}
