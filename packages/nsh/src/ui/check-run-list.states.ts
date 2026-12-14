import type { CIRun } from "@/lib/source-control/types";

type CheckRunListState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: { runs: CIRun[]; now: number };
  openRuns?: string[];
  openSteps?: string[];
};

const START = "2026-03-14T15:04:00Z";
const FINISH = "2026-03-14T15:08:00Z";
const NOW = Date.parse("2026-03-14T16:07:00Z");
const source = { provider: "github", instance: "github.com" } as const;

export const runDetailsUrl = "https://example.com/checks/43";

const failed: CIRun = {
  ...source,
  id: "43",
  name: "Linux",
  status: "completed",
  conclusion: "FAILURE",
  startedAt: START,
  completedAt: FINISH,
  detailsUrl: runDetailsUrl,
  output: {
    title: "Compilation interrompue",
    summary: "L’analyse a trouvé une erreur.\nLe rapport indique le fichier à corriger.",
  },
  annotations: [{
    title: "Type incompatible",
    path: "src/build.ts",
    startLine: 14,
    endLine: 16,
    message: "La propriété target est absente.",
    rawDetails: "Expected BuildOptions",
  }],
  job: {
    jobId: "7",
    workflowName: "Build",
    steps: [
      { name: "Checkout", number: 1, conclusion: "success" },
      { name: "Compile", number: 2, status: "completed", conclusion: "failure", startedAt: START, completedAt: FINISH },
      { name: "Upload", conclusion: "skipped" },
    ],
  },
};

const activeRuns: CIRun[] = [
  { ...source, id: "44", name: "Tests", status: "in_progress", startedAt: START, completedAt: FINISH },
  { ...source, id: "45", name: "Package", status: "queued" },
  { ...source, id: "46", name: "Publish", status: "manual" },
  { ...source, id: "47", name: "Lint", conclusion: "success", startedAt: START, completedAt: "2026-03-14T15:04:21Z", job: { workflowName: "Lint" } },
  { ...source, id: "48", name: "Preview", conclusion: "neutral", startedAt: "invalid" },
  { ...source, id: "49", name: "Release", conclusion: "skipped", startedAt: FINISH, completedAt: START },
];

const rtl: CIRun = {
  ...source,
  id: "50",
  name: "اختبارات الإصدار",
  conclusion: "failure",
  startedAt: START,
  completedAt: "2026-03-14T16:04:00Z",
  output: { title: "تعذّر إكمال الاختبارات", summary: "تحقّق من الإعدادات ثم أعد تشغيل الاختبارات." },
  job: { steps: [{ name: "Compile", conclusion: "failure" }] },
};

const log = Array.from({ length: 16 }, (_, index) => `Compiler output ${index + 1}`).join("\n");
const logs: CIRun = {
  ...source,
  id: "51",
  name: "Documentation",
  conclusion: "success",
  output: { text: log },
};

const overflow: CIRun = {
  ...source,
  id: "52",
  name: "Audit",
  conclusion: "failure",
  annotations: Array.from({ length: 21 }, (_, index) => ({ level: "warning", message: `Finding ${index + 1}` })),
};

export const checkRunListStates: readonly CheckRunListState[] = [
  { id: "check-run-list-base", width: 350, direction: "ltr", props: { runs: [failed], now: NOW } },
  {
    id: "check-run-list-expanded", width: 350, direction: "ltr", props: { runs: [failed], now: NOW },
    openRuns: ["43:Linux:0"], openSteps: ["43:7:2:Compile"],
  },
  { id: "check-run-list-status", width: 350, direction: "ltr", props: { runs: activeRuns, now: NOW } },
  { id: "check-run-list-empty", width: 350, direction: "ltr", props: { runs: [], now: NOW } },
  {
    id: "check-run-list-narrow", width: 170, direction: "ltr", props: {
      runs: [{ ...source, id: "53", name: "Vérification des dépendances de production et des fichiers générés", detailsUrl: runDetailsUrl }],
      now: NOW,
    },
  },
  { id: "check-run-list-rtl", width: 320, direction: "rtl", props: { runs: [rtl], now: NOW }, openRuns: ["50:اختبارات الإصدار:0"] },
  { id: "check-run-list-log", width: 320, direction: "ltr", props: { runs: [logs], now: NOW }, openRuns: ["51:Documentation:0"] },
  { id: "check-run-list-overflow", width: 320, direction: "ltr", props: { runs: [overflow], now: NOW }, openRuns: ["52:Audit:0"] },
];

export const checkRunListColumns = [checkRunListStates.slice(0, 4), checkRunListStates.slice(4, 7), checkRunListStates.slice(7)];

export const checkRunTimestampOptions = { hour: "2-digit", minute: "2-digit", timeZone: "UTC", hour12: false } as const;
