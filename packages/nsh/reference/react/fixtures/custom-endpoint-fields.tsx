import { useLayoutEffect, useState } from "react";

import { ClassificationTarget } from "@/components/sections/classification/classification-target";
import { CustomEndpointFields } from "@/components/sections/classification/CustomEndpointFields";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { createRoutingStore } from "@/stores/useRoutingStore";

import {
  customEndpointFieldsStateRows,
  endpointFixtureError,
  savedFixtureEndpoint,
  testEndpointReport,
} from "../../../src/ui/custom-endpoint-fields.states";
import type { CustomEndpointFieldsState } from "../../../src/ui/custom-endpoint-fields.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

function EndpointFrame({ state }: { state: CustomEndpointFieldsState }) {
  const [store] = useState(() => {
    const routing = createRoutingStore();
    let failSave = state.failFirstSave;
    routing.setState({
      customEndpoint: state.props.customEndpoint
        ? { ...state.props.customEndpoint, format: state.props.customEndpoint.format ?? "systemone" }
        : null,
      setCustomEndpoint: async (endpoint) => {
        if (failSave) {
          failSave = false;
          throw new Error(endpointFixtureError);
        }
        const saved = savedFixtureEndpoint(endpoint, routing.getState().customEndpoint);
        routing.setState({ customEndpoint: { ...saved, format: saved.format ?? "systemone" } });
      },
      clearCustomEndpoint: async () => {
        if (state.holdRemove) await new Promise<void>(() => {});
        routing.setState({ customEndpoint: null });
      },
    });
    return routing;
  });
  const { id, width, direction } = state;
  return (
    <div dir={direction} data-testid={`${id}-frame`} style={{ width }} className="@container">
      <ClassificationTarget.Provider value={{ store, directory: state.props.directory }}>
        <CustomEndpointFields />
      </ClassificationTarget.Provider>
      <Tagger apply={(root) => {
        const section = root.querySelector(`[data-testid="${id}-frame"] > section`);
        if (!section) return;
        const tag = (part: string, element: Element | null | undefined) => element?.setAttribute("data-testid", `${id}-${part}`);
        const info = (element: Element | null | undefined) => element?.querySelector('[data-slot="tooltip-trigger"]');
        tag("section-info", info(section.firstElementChild));
        section.setAttribute("data-testid", id);

        const rows = section.lastElementChild?.firstElementChild?.children;
        if (!rows) return;
        if (state.props.customEndpoint?.pinned) {
          tag("pinned", rows[0]);
          tag("format-row", rows[1]);
          tag("pinned-format", rows[1]?.querySelector("span"));
          return;
        }
        tag("format-row", rows[0]);
        const format = rows[0]?.querySelector('[role="group"]');
        tag("format", format);
        tag("format-info", info(rows[0]));
        tag("systemone", format?.querySelectorAll("button")[0]);
        tag("decisions", format?.querySelectorAll("button")[1]);

        for (const [index, part] of [[1, "url"], [2, "model"], [3, "key"]] as const) {
          tag(`${part}-row`, rows[index]);
          tag(part, rows[index]?.querySelector("input"));
          tag(`${part}-info`, info(rows[index]));
        }

        const actions = rows[4];
        tag("actions-row", actions);
        tag("save", actions?.querySelector("button"));
        tag("remove", actions?.querySelectorAll("button")[1]);
        const testRow = rows[rows.length - 1];
        tag("test-row", testRow);
        tag("test", testRow?.querySelector("button"));
        tag("test-status", testRow?.querySelector('[role="status"]'));
        if (rows[5] !== testRow) tag("error", rows[5]);
      }} />
      <HintPopupTags id={id} />
    </div>
  );
}

function HintPopupTags({ id }: { id: string }) {
  useLayoutEffect(() => {
    const mark = () => {
      for (const part of ["section", "format", "url", "key"]) {
        const trigger = document.querySelector(`[data-testid="${id}-${part}-info"][aria-expanded="true"]`);
        const popupId = trigger?.getAttribute("aria-describedby");
        const popup = popupId ? document.getElementById(popupId) : null;
        popup?.closest('[data-slot="tooltip-content"]')?.setAttribute("data-testid", `${id}-${part}-info-popup`);
      }
    };
    const observer = new MutationObserver(mark);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-describedby", "aria-expanded"] });
    mark();
    return () => observer.disconnect();
  }, [id]);
  return null;
}

function EndpointFrames() {
  const { label, locale, setLocale } = useI18n();
  useLayoutEffect(() => {
    const fetch = window.fetch;
    window.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, location.href);
      if (url.pathname === "/api/routing/classifier/test" || url.pathname === "/api/config/machine-classification/classifier/test") {
        return Promise.resolve(Response.json(testEndpointReport));
      }
      return fetch(input, init);
    };
    return () => { window.fetch = fetch; };
  }, []);

  return (
    <div dir="ltr" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      <Button
        data-testid={locale === "ar" ? "custom-endpoint-fields-arabic-ready" : "custom-endpoint-fields-arabic"}
        size="sm"
        variant="ghost"
        onClick={() => setLocale("ar")}
      >
        {label("ar")}
      </Button>
      {customEndpointFieldsStateRows.map((row) => (
        <div key={row[0].id} style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
          {row.map((state) => <EndpointFrame key={state.id} state={state} />)}
        </div>
      ))}
      <PortalsInFixture />
    </div>
  );
}

export function CustomEndpointFieldsFixture() {
  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <EndpointFrames />
      </TooltipProvider>
    </I18nProvider>
  );
}
