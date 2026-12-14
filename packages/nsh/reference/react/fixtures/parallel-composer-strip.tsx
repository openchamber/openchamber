import { ParallelComposerStrip } from "@/components/chat/composer/parallel/ParallelComposerStrip";
import type { ParallelComposer } from "@/components/chat/composer/parallel/useParallelComposer";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { useGitStore } from "@/stores/useGitStore";

import { parallelComposerStripStates, parallelProjectOf } from "../../../src/ui/parallel-composer-strip.states";
import type { ParallelComposerStripState } from "../../../src/ui/parallel-composer-strip.states";
import { Tagger } from "./tag";

const noop = () => undefined;

const composerOf = (s: ParallelComposerStripState): ParallelComposer => ({
  state: s.composer,
  isActive: true,
  isLaunching: false,
  runCount: 0,
  enter: noop,
  exit: noop,
  addModel: noop,
  setModelVariant: noop,
  incrementModel: noop,
  decrementModel: noop,
  addVariant: noop,
  switchVariant: noop,
  removeVariant: noop,
  setIsolate: noop,
  setBaseBranch: noop,
  setSetupCommands: noop,
  setFuse: noop,
  launch: async () => undefined,
});

function tagStrips(root: HTMLElement) {
  for (const state of parallelComposerStripStates) {
    const strip = root.querySelector(`[data-testid="${state.id}-frame"] [data-parallel-composer]`);
    if (!strip) continue;
    strip.setAttribute("data-testid", state.id);
    const tabs = strip.querySelector('[role="tablist"]');
    tabs?.setAttribute("data-testid", `${state.id}-variants`);
    Array.from(tabs?.children ?? []).slice(0, state.composer.variants.length).forEach((variant, index) => {
      variant.setAttribute("data-testid", `${state.id}-variant-${index}`);
      variant.querySelector('[role="tab"]')?.setAttribute("data-testid", `${state.id}-variant-${index}-tab`);
    });
    const models = tabs ? tabs.nextElementSibling : strip.firstElementChild;
    models?.setAttribute("data-testid", `${state.id}-models`);
    Array.from(models?.children ?? []).slice(0, state.composer.variants[state.composer.active]?.models.length ?? 0)
      .forEach((model, index) => {
        model.setAttribute("data-testid", `${state.id}-model-${index}`);
        const buttons = model.querySelectorAll(":scope > button");
        buttons[buttons.length - 2]?.setAttribute("data-testid", `${state.id}-model-${index}-increment`);
        buttons[buttons.length - 1]?.setAttribute("data-testid", `${state.id}-model-${index}-decrement`);
      });
    Array.from(tabs?.children ?? []).slice(0, state.composer.variants.length).forEach((variant, index) => {
      variant.querySelector(":scope > button:not([role])")?.setAttribute("data-testid", `${state.id}-variant-${index}-remove`);
    });
    const controls = Array.from(models?.querySelectorAll(":scope > button") ?? []);
    controls.at(-2)?.setAttribute("data-testid", `${state.id}-settings`);
    controls.at(-1)?.setAttribute("data-testid", `${state.id}-exit`);
  }
  const dialog = document.querySelector('[role="dialog"]');
  if (dialog) {
    const id = openedFrom;
    if (id) {
      dialog.setAttribute("data-testid", `${id}-dialog`);
      const footer = dialog.querySelector('[data-slot="dialog-footer"]');
      footer?.querySelector("button")?.setAttribute("data-testid", `${id}-dialog-done`);
    }
  }
}

let openedFrom: string | null = null;

const rememberOpener = (event: Event) => {
  const target = event.target instanceof Element ? event.target.closest('[data-testid$="-settings"]') : null;
  const id = target?.getAttribute("data-testid")?.replace(/-settings$/, "");
  if (id) openedFrom = id;
};

document.addEventListener("click", rememberOpener, true);

type DirectoryGitState = ReturnType<typeof useGitStore.getState>["directories"] extends Map<string, infer State> ? State : never;

const gitDirectory = (isGitRepo: boolean): DirectoryGitState => ({
  isGitRepo,
  repoUnreadable: null,
  status: null,
  linesOwed: false,
  branches: null,
  log: null,
  identity: null,
  diffCache: new Map(),
  indexRevision: 0,
  lastRepoCheckAt: 0,
  lastStatusFetch: 0,
  lastStatusChange: 0,
  lastLogFetch: 0,
  lastBranchesFetch: 0,
  lastIdentityFetch: 0,
  logMaxCount: 25,
  askedRemoteOnlyBranches: [],
  isLoadingStatus: false,
  isLoadingLog: false,
  isLoadingBranches: false,
  isLoadingIdentity: false,
});

let gitStatesSet = false;

const setGitStates = () => {
  if (gitStatesSet) return;
  gitStatesSet = true;
  const directories = new Map(useGitStore.getState().directories);
  for (const state of parallelComposerStripStates) {
    if (state.isGitRepository !== null) directories.set(parallelProjectOf(state.id).path, gitDirectory(state.isGitRepository));
  }
  useGitStore.setState({ directories });
};

export function ParallelComposerStripFixture() {
  setGitStates();
  return (
    <I18nProvider>
      <TooltipProvider>
        <Tagger apply={tagStrips} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {parallelComposerStripStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <ParallelComposerStrip parallel={composerOf(state)} project={parallelProjectOf(state.id)} />
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
