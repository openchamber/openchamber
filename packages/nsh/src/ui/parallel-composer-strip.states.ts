import type { ParallelComposerState } from "@/components/chat/composer/parallel/useParallelComposer";

export type ParallelComposerStripState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  composer: ParallelComposerState;
  isGitRepository: boolean | null;
};

export const parallelProjectOf = (stateId: string) => ({ id: `project-${stateId}`, path: `/work/${stateId}` });

const claude = { providerID: "anthropic", modelID: "claude-sonnet", displayName: "Claude Sonnet", count: 1 };
const gpt = { providerID: "openai", modelID: "gpt-5", displayName: "GPT-5", variant: "high", count: 2 };
const longName = { providerID: "openai", modelID: "gpt-5-codex", displayName: "GPT-5 Codex with an unusually long display name", count: 1 };

const state = (overrides: Partial<ParallelComposerState> = {}): ParallelComposerState => ({
  variants: [{ id: "A", text: "", models: [claude, gpt] }],
  active: 0,
  isolate: false,
  baseBranch: "main",
  setupCommands: null,
  fuse: null,
  plan: null,
  ...overrides,
});

export const parallelComposerStripStates: readonly ParallelComposerStripState[] = [
  { id: "parallel-shared", width: 640, direction: "ltr", composer: state(), isGitRepository: true },
  {
    id: "parallel-variants", width: 640, direction: "ltr", isGitRepository: true,
    composer: state({
      variants: [{ id: "A", text: "", models: [claude, gpt] }, { id: "B", text: "", models: [longName] }],
      active: 1,
      isolate: true,
      setupCommands: ["bun install"],
      fuse: { providerID: "anthropic", modelID: "claude-sonnet", displayName: "Claude Sonnet" },
    }),
  },
  { id: "parallel-narrow", width: 320, direction: "ltr", composer: state({ fuse: { providerID: "openai", modelID: "gpt-5" } }), isGitRepository: false },
  { id: "parallel-not-repo-isolated", width: 640, direction: "ltr", composer: state({ isolate: true, setupCommands: ["bun install"] }), isGitRepository: false },
  { id: "parallel-setup-pending", width: 640, direction: "ltr", composer: state({ variants: [{ id: "A", text: "", models: [claude] }], isolate: true }), isGitRepository: true },
  { id: "parallel-rtl", width: 640, direction: "rtl", composer: state({ isolate: true, setupCommands: [] }), isGitRepository: true },
];
