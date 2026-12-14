import type { VoiceApiKeyKind, VoiceApiKeyState } from "@/lib/voiceKeysApi";

type VoiceApiKeyFieldState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: { kind: VoiceApiKeyKind; speechServer?: string | null };
  result?: "pending" | "error";
};

export const voiceApiKeyFieldLocale = "ar";
export const voiceApiKeyFieldFixtureKey = "fixture-key";
export const voiceApiKeyFieldLongDraft = "fixture-keyABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
export const voiceApiKeyFieldErrorID = "voice-api-key-field-save-error";
export { default as voiceApiKeyFieldInteractionStates } from "../../units/voice-api-key-field/interactions.json";

export const voiceApiKeyFieldStates: readonly VoiceApiKeyFieldState[] = [
  { id: "voice-api-key-field-base", width: 420, direction: "ltr", props: { kind: "openai" } },
  { id: "voice-api-key-field-saved", width: 320, direction: "ltr", props: { kind: "openaiCompatible", speechServer: "https://voice.example.test/v1" } },
  { id: "voice-api-key-field-pending", width: 320, direction: "ltr", props: { kind: "stt" }, result: "pending" },
  { id: "voice-api-key-field-failure", width: 320, direction: "ltr", props: { kind: "openaiCompatible", speechServer: null }, result: "error" },
  { id: "voice-api-key-field-narrow", width: 112, direction: "ltr", props: { kind: "openaiCompatible" } },
  { id: "voice-api-key-field-rtl", width: 320, direction: "rtl", props: { kind: "stt", speechServer: null } },
];

type StoreState = {
  voiceApiKeys: VoiceApiKeyState;
  setVoiceApiKey: (kind: VoiceApiKeyKind, value: string | null, speechServer?: string | null) => Promise<boolean>;
};

export function voiceApiKeyFieldFixtureStore(
  store: { getState: () => StoreState; setState: (state: Partial<StoreState>) => void },
  record?: (id: string, operation: "remove" | "fixture-key" | "unexpected-value") => void,
): () => void {
  const { voiceApiKeys, setVoiceApiKey } = store.getState();
  store.setState({
    voiceApiKeys: { openai: false, openaiCompatible: true, stt: true },
    setVoiceApiKey: async (kind, value, speechServer) => {
      const state = voiceApiKeyFieldStates.find(({ props }) => props.kind === kind && props.speechServer === speechServer);
      if (!state) return false;
      record?.(state.id, value === null ? "remove" : value === voiceApiKeyFieldFixtureKey ? "fixture-key" : "unexpected-value");
      if (state.result === "pending") return new Promise<boolean>(() => undefined);
      if (state.result === "error") return false;
      store.setState({ voiceApiKeys: { ...store.getState().voiceApiKeys, [kind]: value !== null } });
      return true;
    },
  });
  return () => store.setState({ voiceApiKeys, setVoiceApiKey });
}
