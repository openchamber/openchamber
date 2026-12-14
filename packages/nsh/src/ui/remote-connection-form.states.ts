import { encodePairingConnectionPayload } from "@/lib/connectionPayload";

import type { RemoteConnectionFormProps } from "./remote-connection-form";

type Props = Pick<RemoteConnectionFormProps, "showBackButton" | "initialUrl" | "initialLabel" | "isRecoveryMode" | "showInstancePicker">;
type Outcome = "ok" | "auth" | "update-recommended" | "incompatible" | "wrong-service" | "unreachable" | "testing" | "failed" | "saving" | "save-error";
type ImportState = "blank" | "invalid" | "ready" | "headers" | "testing" | "failed";

export type RemoteConnectionFormState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  props: Props;
  outcome?: Outcome;
  hosts?: "saved" | "empty" | "failed" | "loading";
  missingSave?: boolean;
  importState?: ImportState;
  switchToLocal?: boolean;
};

export const prefix = "remote-connection-form";
export const sampleUrl = "https://chamber.example.test";
export const latencyMs = 37;
export const bridgeError = "The remote host configuration is unavailable.";
export const probeError = "The remote connection test could not be started.";
export const savedHosts = [
  { id: "office", label: "Office", url: sampleUrl },
  { id: "long", label: "مثيل OpenChamber المخصص لمراجعة التغييرات قبل نشرها على خادم الفريق", url: "https://long.example.test" },
];

export function fixtureImportValue(state: ImportState | undefined): string {
  if (!state || state === "blank") return "";
  if (state === "invalid") return "not-a-connect-link";
  return encodePairingConnectionPayload({
    v: 2,
    pairingId: "fixture",
    secret: "sample",
    candidates: [{ type: "tunnel", url: `https://${state}.pairing.example.test` }],
    headers: state === "headers" ? { "X-Example": "sample" } : undefined,
  });
}

function scenario(name: string, props: Props = {}, other: Partial<Omit<RemoteConnectionFormState, "id" | "props">> = {}): RemoteConnectionFormState {
  return { id: `${prefix}-${name}`, width: 512, height: 468, direction: "ltr", props, ...other };
}

function checked(outcome: Outcome, details: Props = {}, local = false) {
  return scenario(outcome, { initialUrl: `https://${outcome}.example.test`, ...details }, { outcome, switchToLocal: local });
}

function imported(importState: ImportState) {
  return scenario(`import-${importState}`, { showInstancePicker: true }, { importState, hosts: "empty", height: 356 });
}

export const remoteConnectionFormStates: readonly RemoteConnectionFormState[] = [
  scenario("empty"),
  scenario("ready", { initialUrl: sampleUrl, initialLabel: "  Office updated  ", showBackButton: false }),
  scenario("narrow", { initialUrl: "https://long.example.test/openchamber/for/the/whole/review/team", initialLabel: savedHosts[1].label }, { width: 352 }),
  scenario("rtl", { initialUrl: sampleUrl }, { direction: "rtl" }),
  scenario("invalid", { initialUrl: "not a URL" }),
  checked("testing"),
  checked("ok"),
  checked("auth"),
  checked("update-recommended"),
  checked("wrong-service", {}, true),
  checked("unreachable"),
  checked("incompatible", { isRecoveryMode: true }, true),
  checked("failed"),
  checked("saving"),
  checked("save-error"),
  scenario("picker", { showInstancePicker: true, showBackButton: false }, { hosts: "saved", height: 356, direction: "rtl" }),
  scenario("picker-empty", { showInstancePicker: true }, { hosts: "empty", height: 356 }),
  scenario("picker-error", { showInstancePicker: true }, { hosts: "failed", height: 356 }),
  scenario("picker-loading", { showInstancePicker: true }, { hosts: "loading", height: 356 }),
  imported("blank"),
  imported("invalid"),
  imported("ready"),
  imported("headers"),
  imported("testing"),
  imported("failed"),
];

export const withoutWriter = scenario("without-writer", { initialUrl: "https://without-writer.example.test" }, { missingSave: true });

export function connectionFormStatesFor(id: string | null | undefined) {
  const chosen = [...remoteConnectionFormStates, withoutWriter].find((state) => state.id === id);
  return chosen ? [chosen] : remoteConnectionFormStates;
}
