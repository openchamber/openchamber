import type { CustomEndpointInput } from "@/lib/routing/routingApi";

import interactions from "../../units/custom-endpoint-fields/interactions.json";
import type { CustomEndpointFieldsProps } from "./custom-endpoint-fields";

type Endpoint = NonNullable<CustomEndpointFieldsProps["customEndpoint"]>;

export type CustomEndpointFieldsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Pick<CustomEndpointFieldsProps, "customEndpoint" | "directory">;
  failFirstSave?: boolean;
  holdRemove?: boolean;
};

const legacy: Endpoint = {
  url: "https://jev.example.com/v1/systemone",
  model: "jev-latest",
  keyPresent: false,
  pinned: false,
};

const decisions: Endpoint = {
  url: "https://gateway.example.com/v1/decisions",
  model: "openai/gpt-5-mini",
  keyPresent: true,
  pinned: false,
  format: "decisions",
};

export const linkedEndpointDirectory = "/workspaces/linked";

export const customEndpointFieldsStateRows: readonly (readonly CustomEndpointFieldsState[])[] = [
  [
    { id: "custom-endpoint-fields-empty", width: 300, direction: "ltr", props: {} },
    { id: "custom-endpoint-fields-decisions", width: 300, direction: "ltr", props: { customEndpoint: decisions } },
    {
      id: "custom-endpoint-fields-redacted",
      width: 300,
      direction: "ltr",
      props: { customEndpoint: { ...decisions, urlRedacted: true }, directory: linkedEndpointDirectory },
      failFirstSave: true,
      holdRemove: true,
    },
    { id: "custom-endpoint-fields-narrow", width: 240, direction: "ltr", props: { customEndpoint: legacy } },
  ],
  [
    { id: "custom-endpoint-fields-pinned", width: 360, direction: "ltr", props: { customEndpoint: { ...legacy, pinned: true } } },
    {
      id: "custom-endpoint-fields-rtl",
      width: 400,
      direction: "rtl",
      props: {
        customEndpoint: {
          ...decisions,
          url: "https://regional-gateway.example.com/v1/decisions",
          model: "نموذج تصنيف الطلبات للمشاريع التجريبية وبيئات التطوير",
          pinned: true,
        },
      },
    },
  ],
];

export const customEndpointFieldsStates = customEndpointFieldsStateRows.flat();
export const customEndpointFieldsInteractionStates = interactions;
export const endpointFixtureError = "The endpoint could not be saved.";
export const endpointFixtureKey = "fixture-only";
export const replacementEndpointUrl = "https://replacement.example.com/v1/decisions";
export const testEndpointReport = { ok: false, reason: "unavailable" } as const;

export function savedFixtureEndpoint(input: CustomEndpointInput, previous: Endpoint | null): Endpoint {
  return {
    url: input.url,
    model: input.model,
    keyPresent: Boolean(input.key || (previous?.url === input.url && !previous.urlRedacted && previous.keyPresent)),
    pinned: false,
    format: input.format ?? "systemone",
  };
}
