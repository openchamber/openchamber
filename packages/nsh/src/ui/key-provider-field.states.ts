export type KeyProviderFieldState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  field: "compatible" | "stt";
  props: {
    serverUrl: string;
    committedUrl: string;
  };
};

const address = { serverUrl: "https://voice.example.com/v1", committedUrl: "https://voice.example.com/v1" };

export const KEY_PROVIDER_FIXTURE = { compatibleTyped: false, sttTyped: true } as const;

export const keyProviderFieldStates: readonly KeyProviderFieldState[] = [
  { id: "key-provider-field-compatible", width: 420, direction: "ltr", field: "compatible", props: address },
  { id: "key-provider-field-compatible-narrow", width: 220, direction: "ltr", field: "compatible", props: address },
  { id: "key-provider-field-stt", width: 420, direction: "ltr", field: "stt", props: address },
  { id: "key-provider-field-stt-rtl", width: 420, direction: "rtl", field: "stt", props: address },
];
