import type { ToolPart } from "@/lib/opencode/model";

export type GeneratedImagesState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    paths: readonly string[];
  };
};

export const generatedImagesPart: ToolPart = {
  id: "prt_image",
  sessionID: "ses_images",
  messageID: "msg_images",
  type: "tool",
  callID: "call_image",
  tool: "generate_image",
  state: {
    status: "completed",
    input: {},
    output: "",
    time: { start: 1_767_000_000_000, end: 1_767_000_004_000 },
  },
};

const IMAGE = "/workspace/openchamber/.opencode/images/fox-in-the-snow.png";

export const generatedImagesStates: readonly GeneratedImagesState[] = [
  { id: "generated-images-one", width: 480, direction: "ltr", props: { paths: [IMAGE] } },
  { id: "generated-images-two", width: 480, direction: "ltr", props: { paths: [IMAGE, "/workspace/openchamber/.opencode/images/fox-at-night.png"] } },
  { id: "generated-images-windows", width: 480, direction: "ltr", props: { paths: ["C:\\Users\\you\\Pictures\\fox.png"] } },
  { id: "generated-images-spaces", width: 480, direction: "ltr", props: { paths: ["/workspace/openchamber/.opencode/images/fox in the snow.png"] } },
  { id: "generated-images-empty", width: 480, direction: "ltr", props: { paths: [] } },
  { id: "generated-images-narrow", width: 200, direction: "ltr", props: { paths: [IMAGE] } },
  { id: "generated-images-long-name", width: 480, direction: "ltr", props: { paths: ["/workspace/openchamber/.opencode/images/a-red-fox-sitting-in-the-snow-under-the-northern-lights-during-a-winter-night.png"] } },
  { id: "generated-images-rtl", width: 480, direction: "rtl", props: { paths: [IMAGE] } },
];
