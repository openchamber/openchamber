import type { InstanceServiceUrlsProps } from "./instance-service-urls";

type InstanceServiceUrlsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Pick<InstanceServiceUrlsProps, "info" | "label">;
  translatedLabel?: boolean;
  response?: "pending" | "network-error" | { status: number; body: string };
};

const port = 3210;
const tunnelUrl = "https://tunnel.example/";
const longTunnelUrl = "https://tunnel.example/openchamber/instances/another-workspace-with-a-very-long-name/";

export const instanceServiceUrlsStates: readonly InstanceServiceUrlsState[] = [
  {
    id: "instance-service-urls-base",
    width: 440,
    direction: "ltr",
    props: { info: { port, tunnelUrl } },
  },
  {
    id: "instance-service-urls-application",
    width: 320,
    direction: "ltr",
    props: { info: { port, tunnelUrl: null } },
    translatedLabel: true,
  },
  {
    id: "instance-service-urls-tunnel",
    width: 320,
    direction: "ltr",
    props: { label: "", info: { port: null, tunnelUrl } },
    response: { status: 200, body: JSON.stringify({ port: "3210", tunnelUrl: ` ${tunnelUrl} ` }) },
  },
  {
    id: "instance-service-urls-narrow",
    width: 160,
    direction: "ltr",
    props: { info: { port, tunnelUrl: longTunnelUrl } },
    translatedLabel: true,
  },
  {
    id: "instance-service-urls-rtl",
    width: 520,
    direction: "rtl",
    props: { label: "عناوين URL للنسخة", info: { port, tunnelUrl: longTunnelUrl } },
  },
  {
    id: "instance-service-urls-loading",
    width: 320,
    direction: "ltr",
    props: {},
    response: "pending",
  },
  {
    id: "instance-service-urls-empty",
    width: 320,
    direction: "ltr",
    props: { info: { port: null, tunnelUrl: null } },
    translatedLabel: true,
    response: { status: 200, body: JSON.stringify({ port: 0, tunnelUrl: " " }) },
  },
  {
    id: "instance-service-urls-http-error",
    width: 320,
    direction: "ltr",
    props: { info: null },
    response: { status: 503, body: JSON.stringify({ port, tunnelUrl }) },
  },
  {
    id: "instance-service-urls-invalid-json",
    width: 320,
    direction: "ltr",
    props: { info: null },
    response: { status: 200, body: "{" },
  },
  {
    id: "instance-service-urls-network-error",
    width: 320,
    direction: "ltr",
    props: { info: null },
    response: "network-error",
  },
];
