import type { GeneratedResult } from "@/components/chat/message/parts/generatedJsonResult";
import type { ChangeRequestTerm } from "@/lib/source-control/providers/descriptor";

export const generatedJsonResultCardLocale = "es";
export const generatedJsonResultCardFailedCopyText = "Keep repository selection";

export type GeneratedJsonResultCardState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: { result: GeneratedResult; changeRequestTerm?: ChangeRequestTerm };
  clipboardFails?: boolean;
};

const commit = (subject: string, highlights: string[]): GeneratedResult => ({
  kind: "commit", subject, highlights, raw: JSON.stringify({ subject, highlights }),
});

const request = (title: string, body: string): GeneratedResult => ({
  kind: "pr", title, body, raw: JSON.stringify({ title, body }),
});

export const generatedJsonResultCardRows: readonly (readonly GeneratedJsonResultCardState[])[] = [
  [
    {
      id: "generated-json-result-card-commit", width: 360, direction: "ltr",
      props: { result: commit("Fix JSON preview", ["Keep line breaks", "Preserve indentation"]) },
    },
    {
      id: "generated-json-result-card-copy-failure", width: 360, direction: "ltr", clipboardFails: true,
      props: { result: commit(generatedJsonResultCardFailedCopyText, []) },
    },
    {
      id: "generated-json-result-card-pull-request", width: 360, direction: "ltr",
      props: { result: request("Preview generated updates", "Checklist:\n  Keep spaces\n\nShip after review.") },
    },
  ],
  [
    {
      id: "generated-json-result-card-narrow", width: 250, direction: "ltr",
      props: { result: request("Revisión de la configuración", "Comprueba los mensajes.\n\nMantén los espacios\n  y la sangría del resumen.") },
    },
    {
      id: "generated-json-result-card-merge-request", width: 360, direction: "ltr",
      props: { result: request("Show branch details", ""), changeRequestTerm: "mergeRequest" },
    },
    {
      id: "generated-json-result-card-rtl", width: 360, direction: "rtl",
      props: { result: commit("إصلاح معاينة النتائج", ["الاحتفاظ بالأسطر", "الاحتفاظ بالمسافات"]) },
    },
  ],
  [
    {
      id: "generated-json-result-card-change", width: 360, direction: "ltr",
      props: { result: request("", "Sync the project after approval."), changeRequestTerm: "change" },
    },
    {
      id: "generated-json-result-card-empty", width: 360, direction: "ltr",
      props: { result: request("", "") },
    },
  ],
];

export const generatedJsonResultCardStates = generatedJsonResultCardRows.flat();
