import type { InProgressOperationBannerProps } from "./in-progress-operation-banner";

type BannerState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Omit<InProgressOperationBannerProps, "onContinue" | "onAbort" | "onResolveWithAI" | "testID">;
  resolveWithAI?: boolean;
  holdOperation?: boolean;
};

const merge = { head: "feature/sidebar", message: "" };
const rebase = { headName: "refs/heads/sidebar", onto: "a1b2c3d" };
const noMerge = { mergeInProgress: null };
const noRebase = { rebaseInProgress: null };

function state(
  name: string,
  props: BannerState["props"],
  options: Partial<Pick<BannerState, "width" | "direction" | "resolveWithAI" | "holdOperation">> = {},
): BannerState {
  return {
    id: `in-progress-operation-banner-${name}`,
    width: 604,
    direction: "ltr",
    props,
    ...options,
  };
}

export const inProgressOperationBannerLocale = "fr";

export const inProgressOperationBannerColumns = [
  [
    state("base", { mergeInProgress: merge, ...noRebase }, { holdOperation: true }),
    state("one-conflict", { ...noMerge, rebaseInProgress: rebase, conflictCount: 1 }, { resolveWithAI: true }),
    state("loading", { mergeInProgress: merge, ...noRebase, isLoading: true }),
    state("loading-conflicts", { ...noMerge, rebaseInProgress: rebase, conflictCount: 3, isLoading: true }, { resolveWithAI: true }),
    state("empty", { mergeInProgress: undefined, ...noRebase }),
    state("invalid", { mergeInProgress: { head: "", message: "" }, rebaseInProgress: { headName: "", onto: "" } }),
  ],
  [
    state("onto-only", { ...noMerge, rebaseInProgress: { headName: "", onto: rebase.onto } }),
    state("no-agent", { ...noMerge, rebaseInProgress: { headName: rebase.headName, onto: "" }, conflictCount: 2 }),
    state("both", { mergeInProgress: { ...merge, message: "Fusion de la branche des paramètres" }, rebaseInProgress: rebase }),
    state("narrow", {
      mergeInProgress: { ...merge, message: "Mettre à jour le panneau et les raccourcis clavier du projet" },
      ...noRebase,
      conflictCount: 12,
    }, { width: 296, resolveWithAI: true }),
    state("rtl", { ...noMerge, rebaseInProgress: rebase, conflictCount: 1 }, { direction: "rtl", resolveWithAI: true }),
  ],
];

export const inProgressOperationBannerStates = inProgressOperationBannerColumns.flat();
