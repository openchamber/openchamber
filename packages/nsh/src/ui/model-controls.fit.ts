import { signal } from "nsh";

import { rem, scaled } from "./root-size";

const MODEL_LIST_MAX_HEIGHT = 400;
const MODEL_MENU_CHROME_HEIGHT = 64;
const MODEL_LIST_MIN_HEIGHT = 120;

export const modelListHeight = (room: number | null): number => room === null
  ? MODEL_LIST_MAX_HEIGHT
  : Math.max(MODEL_LIST_MIN_HEIGHT, Math.min(MODEL_LIST_MAX_HEIGHT, room - scaled(MODEL_MENU_CHROME_HEIGHT)));

export type ModelControlsSize = "mobile" | "vscode" | "default";

export type ModelControlsFit = {
  modelLabel: boolean;
  agentLabel: boolean;
  variantTrigger: boolean;
  variantLabel: boolean;
  variantIcon: boolean;
  collapsedRow: boolean;
};

const VARIANT_TRIGGER_MIN_WIDTH = 110.9;

const WIDE: ModelControlsFit = {
  modelLabel: true,
  agentLabel: true,
  variantTrigger: true,
  variantLabel: true,
  variantIcon: false,
  collapsedRow: false,
};

export function modelControlsFit(width: number | null, size: ModelControlsSize): ModelControlsFit {
  if (width === null || size === "mobile") return WIDE;
  if (size === "vscode") {
    const narrowVariant = width <= rem(9);
    return { ...WIDE, modelLabel: width > rem(10), agentLabel: width > rem(11), variantLabel: !narrowVariant, variantIcon: narrowVariant };
  }
  const collapsed = width <= rem(12);
  return {
    ...WIDE,
    modelLabel: width > rem(14),
    agentLabel: !collapsed,
    variantTrigger: width > VARIANT_TRIGGER_MIN_WIDTH,
    collapsedRow: collapsed,
  };
}

export function createModelControlsFit(size: () => ModelControlsSize) {
  const width = signal<number | null>(null);
  return {
    sizeVariant: size,
    measure: (next: number) => width.set(next),
    fit: () => modelControlsFit(width(), size()),
  };
}
