import type { GitLogEntry } from "@/lib/api/types";
import type { CommitActionsController } from "@/components/views/git/useCommitActions";

type ActionFlags = Pick<CommitActionsController,
  "busyHash" | "canMutate" | "hasCheckout" | "hasCreateBranch" | "hasCherryPick" | "hasRevert" | "hasReset"
>;

type State = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: { hash: string; commit: GitLogEntry | null; focusOnMount: boolean };
  actionFlags?: Partial<ActionFlags>;
};

const hash = "a41b8e63f2e93da000df75e97aaf82523213c096";
const commit: GitLogEntry = {
  hash,
  message: "Améliorer la liste des fichiers",
  author_name: "Camille Roux",
  author_email: "camille@example.test",
  date: "2026-03-16T12:00:00Z",
  body: "",
  refs: "",
  filesChanged: 2,
  insertions: 7,
  deletions: 3,
  parents: [],
};

const props = { hash, commit, focusOnMount: false };

export const commitDrillHeaderLocale = "fr";

export const commitDrillHeaderStates: readonly State[] = [
  { id: "commit-drill-header-base", width: 320, direction: "ltr", props },
  { id: "commit-drill-header-hash-only", width: 320, direction: "ltr", props: { ...props, hash: "b5e8ed632ef46b0e", commit: null } },
  {
    id: "commit-drill-header-empty-message", width: 320, direction: "ltr",
    props: { ...props, commit: { ...commit, message: "", author_name: "" } },
  },
  {
    id: "commit-drill-header-narrow", width: 168, direction: "ltr",
    props: {
      ...props,
      commit: {
        ...commit,
        message: "Réorganiser les fichiers modifiés dans la comparaison de la branche distante",
        author_name: "Camille Roux de Saint Antoine",
      },
    },
  },
  {
    id: "commit-drill-header-rtl", width: 320, direction: "rtl",
    props: { ...props, commit: { ...commit, message: "إعادة ترتيب الملفات المعدلة في مقارنة الفروع", author_name: "نور الحسن" } },
  },
  {
    id: "commit-drill-header-readonly", width: 320, direction: "ltr",
    props: { ...props, commit: { ...commit, message: "Mettre à jour la documentation" } },
    actionFlags: { canMutate: false },
  },
  {
    id: "commit-drill-header-busy", width: 320, direction: "ltr",
    props: { ...props, commit: { ...commit, message: "Rétablir la vue précédente" } },
    actionFlags: { busyHash: "8a59a861" },
  },
  {
    id: "commit-drill-header-reset-only", width: 320, direction: "ltr",
    props: { ...props, commit: { ...commit, message: "Simplifier le filtre" } },
    actionFlags: { hasCheckout: false, hasCreateBranch: false, hasCherryPick: false, hasRevert: false },
  },
  {
    id: "commit-drill-header-focused", width: 320, direction: "ltr",
    props: { ...props, commit: { ...commit, message: "Restaurer le focus du panneau" }, focusOnMount: true },
  },
];

export function commitDrillHeaderActions<Dialogs>(
  state: State,
  dialogs: Dialogs,
  record: (action: string, entry: GitLogEntry) => void,
): Omit<CommitActionsController, "dialogs"> & { dialogs: Dialogs } {
  const action = (name: string, entry: GitLogEntry) => {
    record(name, entry);
    return undefined;
  };
  return {
    busyHash: null,
    canMutate: true,
    hasCheckout: true,
    hasCreateBranch: true,
    hasCherryPick: true,
    hasRevert: true,
    hasReset: true,
    ...state.actionFlags,
    copySha: (entry) => action("copy-sha", entry),
    checkout: (entry) => action("checkout", entry),
    openCreateBranch: (entry) => action("create-branch", entry),
    cherryPick: (entry) => action("cherry-pick", entry),
    revert: (entry) => action("revert", entry),
    reset: (entry, mode) => action(`reset-${mode}`, entry),
    dialogs,
  };
}
