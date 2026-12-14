export type LongVoicePickerState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    voices: readonly string[];
    value: string | null;
  };
};

const NAMES = ["af_alloy", "af_aoede", "af_bella", "af_heart", "af_jessica", "af_kore", "af_nicole", "af_nova", "af_river", "af_sarah", "af_sky", "am_adam", "am_echo", "am_eric", "am_fenrir", "am_liam", "am_michael", "am_onyx", "am_puck", "bf_alice", "bf_emma", "bf_isabella", "bf_lily", "bm_daniel", "bm_fable", "bm_george", "bm_lewis", "ef_dora", "em_alex", "ff_siwis", "hf_alpha", "hm_omega", "if_sara", "im_nicola", "jf_alpha", "pf_dora", "zf_xiaobei", "zm_yunjian"];

export const LONG_VOICE_PICKER_VOICES: readonly string[] = NAMES;
const LONG = "af_heart_with_a_very_long_voice_identifier_from_a_custom_speech_server_v2";

export const longVoicePickerStates: readonly LongVoicePickerState[] = [
  { id: "long-voice-picker-base", width: 320, direction: "ltr", props: { voices: NAMES, value: "af_heart" } },
  { id: "long-voice-picker-custom", width: 320, direction: "ltr", props: { voices: NAMES, value: null } },
  { id: "long-voice-picker-long", width: 320, direction: "ltr", props: { voices: [...NAMES, LONG], value: LONG } },
  { id: "long-voice-picker-narrow", width: 160, direction: "ltr", props: { voices: NAMES, value: LONG } },
  { id: "long-voice-picker-rtl", width: 320, direction: "rtl", props: { voices: NAMES, value: "af_heart" } },
];
