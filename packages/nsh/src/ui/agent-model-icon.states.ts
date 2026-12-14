import type { AgentModelIconProps } from "./agent-model-icon";

type AgentColorToken = "syntax-number" | "syntax-type" | "syntax-operator";

type AgentModelIconState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Pick<AgentModelIconProps, "agentName" | "agentColor">;
  colorToken?: Record<"light" | "dark", AgentColorToken>;
};

export const localizedAgent = {
  agentName: "وكيل مراجعة التغييرات والتحقق من نتائج الاختبارات قبل إصدار التطبيق",
  agentColor: "#ab4686",
};

export const agentModelIconStates: readonly AgentModelIconState[] = [
  { id: "agent-model-icon-no-agent", width: 320, direction: "ltr", props: { agentName: undefined } },
  { id: "agent-model-icon-build", width: 320, direction: "ltr", props: { agentName: "build" } },
  {
    id: "agent-model-icon-assigned",
    width: 320,
    direction: "ltr",
    props: { agentName: "plan" },
    colorToken: { light: "syntax-number", dark: "syntax-type" },
  },
  {
    id: "agent-model-icon-unknown",
    width: 320,
    direction: "ltr",
    props: { agentName: "unknown-agent" },
    colorToken: { light: "syntax-operator", dark: "syntax-operator" },
  },
  { id: "agent-model-icon-narrow", width: 12, direction: "ltr", props: { agentName: "build" } },
  { id: "agent-model-icon-configured-rtl", width: 320, direction: "rtl", props: localizedAgent },
];
