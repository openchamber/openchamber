import type { CompatibleVoiceList } from "./compatible-voice-field";

export const VOICE_FIELD_URL = "https://voice-fixture.test/v1";
export const SAVED_VOICE = "af_sky";
export const SHORT_VOICES = ["af_bella", SAVED_VOICE, "custom", "$custom", "voice_with_a_long_server_generated_identifier"];
export const THOUSAND_VOICES = Array.from({ length: 1000 }, (_, index) => `voice_${String(index).padStart(4, "0")}`);
const LONG_VOICES = [...SHORT_VOICES, ...THOUSAND_VOICES.slice(0, 101 - SHORT_VOICES.length)];

type Failure = Extract<CompatibleVoiceList, { kind: "failed" }>["code"];
type Result = CompatibleVoiceList | { kind: "uncommitted" | "loading" | "empty" | "late-on-focus" | "late-on-blur" };
const listed = (voices: readonly string[]) => ({ kind: "listed", voices } as const);
const failed = (code: Failure) => ({ kind: "failed", code } as const);

function state(name: string, result: Result, parts: readonly string[], width = 384, direction: "ltr" | "rtl" = "ltr") {
  return { id: `compatible-voice-field-${name}`, result, parts: ["status", ...parts], width, direction };
}

export const compatibleVoiceFieldRows = [
  [
    state("short", listed(SHORT_VOICES), ["select"]),
    state("base", { kind: "uncommitted" }, ["input"]),
    state("narrow", listed(SHORT_VOICES), ["select"], 200),
  ],
  [
    state("short-missing", listed(["af_bella"]), ["select", "input"]),
    state("rtl", listed(SHORT_VOICES), ["select"], 384, "rtl"),
    state("threshold", listed(LONG_VOICES.slice(0, 100)), ["select"]),
  ],
  [
    state("long", listed(LONG_VOICES), ["long"]),
    state("long-missing", listed(THOUSAND_VOICES), ["long", "input"]),
    state("empty", { kind: "empty" }, ["input"]),
  ],
  [
    state("loading", { kind: "loading" }, ["input"]),
    state("late-on-focus", { kind: "late-on-focus" }, ["input"]),
    state("late-on-blur", { kind: "late-on-blur" }, ["input"]),
  ],
  [
    state("rejected", failed("rejected_key"), ["input", "action"]),
    state("withheld", failed("key_not_sent"), ["input", "action"]),
    state("unreachable", failed("unreachable"), ["input", "action"]),
  ],
  [
    state("redirected", failed("redirected"), ["input"]),
    state("oversized", failed("list_too_large"), ["input"]),
    state("failed", failed("upstream_error"), ["input", "action"]),
  ],
  [
    state("invalid", failed("invalid_base_url"), ["input"]),
    state("enterprise", failed("enterprise_mode"), ["input"]),
    state("remote-disabled", failed("remote_disabled"), ["input"]),
  ],
];

export const compatibleVoiceFieldStates = compatibleVoiceFieldRows.flat();
export type CompatibleVoiceFieldState = (typeof compatibleVoiceFieldStates)[number];

export function retryResult(code: Failure): readonly string[] {
  if (code === "unreachable") return [];
  return code === "upstream_error" ? LONG_VOICES : SHORT_VOICES;
}
