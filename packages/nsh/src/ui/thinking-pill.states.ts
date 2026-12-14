export type ThinkingPillState = {
  id: string;
  width: number;
  direction?: "rtl";
  initiallyOpen?: boolean;
  props: {
    value: string;
    options: string[];
    disabled?: boolean;
    isMobile?: boolean;
  };
};

export const THINKING_PILL_LOCALE = "fr";

const options = ["low", "medium", "high"];
const longOption = "extremely high reasoning effort with additional analysis";

export const thinkingPillStates: readonly ThinkingPillState[] = [
  { id: "thinking-pill-default", width: 320, props: { value: "", options } },
  { id: "thinking-pill-selected", width: 320, props: { value: "medium", options } },
  { id: "thinking-pill-unknown", width: 320, props: { value: "custom", options } },
  { id: "thinking-pill-empty", width: 320, props: { value: "", options: [] } },
  { id: "thinking-pill-disabled", width: 320, props: { value: "", options, disabled: true } },
  { id: "thinking-pill-narrow", width: 160, props: { value: longOption, options: [longOption] } },
  { id: "thinking-pill-rtl", width: 320, direction: "rtl", props: { value: "تفكير عميق", options: ["تفكير موجز", "تفكير عميق"] } },
  { id: "thinking-pill-open", width: 320, initiallyOpen: true, props: { value: "medium", options } },
];

export const thinkingPillMobileStates: readonly ThinkingPillState[] = [
  { id: "thinking-pill-mobile", width: 160, props: { value: "", options, isMobile: true } },
];
