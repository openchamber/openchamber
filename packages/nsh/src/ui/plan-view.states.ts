import type { SavedProjectPlanTarget } from "@/lib/projectContextApi";

type State = {
  id: string;
  status: "none" | "ready" | "loading" | "error";
  raw: string;
  mode?: "preview" | "edit";
  mobile?: boolean;
  rtl?: boolean;
  managed?: boolean;
  git?: boolean;
  held?: boolean;
  saveFails?: boolean;
  progress?: { done: number; total: number };
  tts?: "ready" | "playing";
  width?: number;
};

const raw = "# Plan A\n\nOriginal";
export const PLAN_TARGET: SavedProjectPlanTarget = { projectRef: { id: "plan-fixture", path: "/plan-fixture" }, planId: "A" };

export const planViewStates: readonly State[] = [
  { id: "plan", status: "ready", raw, git: true, progress: { done: 1, total: 3 } },
  { id: "empty", status: "ready", raw: "# Plan A\n" },
  { id: "no-plan", status: "none", raw: "" },
  { id: "loading", status: "loading", raw },
  { id: "load-error", status: "error", raw },
  { id: "editor", status: "ready", raw, mode: "edit" },
  { id: "editor-held", status: "ready", raw, mode: "edit", held: true },
  { id: "save-error", status: "ready", raw, mode: "edit", saveFails: true },
  { id: "no-git", status: "ready", raw },
  { id: "managed", status: "ready", raw, managed: true },
  { id: "phone", status: "ready", raw, mobile: true, width: 360 },
  { id: "translated-rtl", status: "ready", raw: "# خطة إصلاح تسجيل الدخول في المشروع\n\nالخطوة الأولى: التحقق من مهام المشروع.", rtl: true, width: 330 },
  { id: "speaking", status: "ready", raw, tts: "playing" },
  { id: "read-aloud", status: "ready", raw, tts: "ready" },
  { id: "complete-progress", status: "ready", raw, progress: { done: 3, total: 3 } },
];

export const planTarget = (state: State): SavedProjectPlanTarget => state.managed
  ? { ...PLAN_TARGET, projectRef: { id: "openchamber:chats", path: PLAN_TARGET.projectRef.path } }
  : PLAN_TARGET;

export const planViewCase = (id: string) => planViewStates.find((state) => state.id === id) ?? planViewStates[0];
