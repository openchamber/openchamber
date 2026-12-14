import type { StreamingPlainTextOutputProps } from "./streaming-plain-text-output";

export type StreamingPlainTextOutputState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Pick<StreamingPlainTextOutputProps, "output">;
};

export const streamingPlainTextOutputStates: readonly StreamingPlainTextOutputState[] = [
  { id: "streaming-plain-text-output-empty", width: 320, direction: "ltr", props: { output: "" } },
  { id: "streaming-plain-text-output-base", width: 320, direction: "ltr", props: { output: "Building workspace..." } },
  {
    id: "streaming-plain-text-output-whitespace",
    width: 320,
    direction: "ltr",
    props: { output: "Files:\n  src/index.ts\n\n  <untitled>" },
  },
  {
    id: "streaming-plain-text-output-long-translated",
    width: 320,
    direction: "ltr",
    props: { output: "Preparando el entorno de trabajo y comprobando los archivos del proyecto antes de compilar." },
  },
  {
    id: "streaming-plain-text-output-narrow",
    width: 160,
    direction: "ltr",
    props: { output: "0123456789abcdef0123456789abcdef" },
  },
  {
    id: "streaming-plain-text-output-rtl",
    width: 320,
    direction: "rtl",
    props: { output: "اكتمل بناء المشروع" },
  },
];
