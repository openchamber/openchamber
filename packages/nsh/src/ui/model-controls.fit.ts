import { signal } from "nsh";

export type ModelControlsSize = "mobile" | "vscode" | "default";

export type ModelControlsFit = {
  modelLabel: boolean;
  agentLabel: boolean;
  variantTrigger: boolean;
  variantLabel: boolean;
  variantIcon: boolean;
  collapsedRow: boolean;
};

const REM = 16;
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
    const narrowVariant = width <= 9 * REM;
    return { ...WIDE, modelLabel: width > 10 * REM, agentLabel: width > 11 * REM, variantLabel: !narrowVariant, variantIcon: narrowVariant };
  }
  const collapsed = width <= 12 * REM;
  return {
    ...WIDE,
    modelLabel: width > 14 * REM,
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
