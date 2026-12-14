import type { DeviceFlowCodeProps } from "./device-flow-code";

type DeviceFlowCodeState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Omit<DeviceFlowCodeProps, "onOpen" | "onCancel" | "testID">;
};

const github = {
  code: "X7KP-9QMT",
  description: "In GitHub, enter the following code to authorize this device:",
  openLabel: "Open GitHub",
};

export const deviceFlowCodeStates: readonly DeviceFlowCodeState[] = [
  { id: "device-flow-code-base", width: 420, direction: "ltr", props: github },
  { id: "device-flow-code-disabled", width: 420, direction: "ltr", props: { ...github, disabled: true } },
  {
    id: "device-flow-code-custom",
    width: 420,
    direction: "ltr",
    props: {
      title: "Confirm the sign-in request in your organization's browser",
      code: "X7KP-9QMT-6HFP-2RNB",
      description: "Check that the authorization page shows the same code. Confirm the request in your browser and return to OpenChamber to finish signing in.",
      openLabel: "Open the verification page in your browser",
    },
  },
  { id: "device-flow-code-narrow", width: 188, direction: "ltr", props: github },
  {
    id: "device-flow-code-rtl",
    width: 420,
    direction: "rtl",
    props: {
      title: "أكّد في المتصفح",
      code: "M5GR-2NZK",
      description: "على \u2068example.com\u2069، تحقّق من أن الصفحة تعرض هذا الرمز ثم أكّد:",
      openLabel: "فتح المتصفح",
    },
  },
  {
    id: "device-flow-code-empty",
    width: 420,
    direction: "ltr",
    props: { ...github, title: "", code: "", description: "" },
  },
];

export const deviceFlowCodeColumns = [deviceFlowCodeStates.slice(0, 3), deviceFlowCodeStates.slice(3)];
