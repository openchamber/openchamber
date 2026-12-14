import type { SnippetDraft } from "@/stores/useSnippetsStore";
import type { Snippet } from "@/types/snippet";

import type { SnippetsPageState } from "./snippets-page";

export const REVIEW: Snippet = {
  name: "review",
  content: "Review the change in {{branch}} against main. List correctness problems first, then style.",
  aliases: ["rv", "check"],
  description: "Ask for a review of the current branch",
  filePath: "~/.config/opencode/snippets/review.md",
  source: "global",
};

export const STANDUP: Snippet = {
  name: "standup",
  content: "Summarize what changed since yesterday.",
  aliases: [],
  filePath: "/repo/.opencode/snippets/standup.md",
  source: "project",
};

const LONG: Snippet = {
  ...REVIEW,
  description: "راجع التغييرات في هذا الفرع، ثم اكتب وصفًا للمشكلات التي قد تظهر بعد النشر.",
  filePath: "/repo/.opencode/snippets/a-long-file-name-that-does-not-fit-on-one-line-in-a-narrow-settings-pane.md",
};

type Variant = {
  id: string;
  width: number;
  height: number;
  locale: "en" | "ar";
  directory?: string;
  selected: string | null;
  snippets: Snippet[];
  draft: SnippetDraft | null;
  editorDraft: SnippetDraft | null;
  preview?: "loading" | "empty" | "failed";
  write?: "saving" | "taken" | "failed";
};

function variant(name: string, values: Partial<Variant> = {}): Variant {
  return {
    id: `snippets-page-${name}`,
    width: 640,
    height: 720,
    locale: "en",
    selected: REVIEW.name,
    snippets: [REVIEW, STANDUP],
    draft: null,
    editorDraft: null,
    ...values,
  };
}

function draft(name: string, content = ""): Partial<Variant> {
  return { selected: name, draft: { name, scope: "global", content } };
}

export const snippetsPageStates = [
  variant("edit"),
  variant("empty", { height: 320, selected: null, snippets: [] }),
  variant("missing", { height: 320, selected: "removed", draft: { name: "other", scope: "global" } }),
  variant("alias", { selected: "rv" }),
  variant("global-only", { selected: STANDUP.name }),
  variant("project", { directory: "/repo" }),
  variant("new", draft("release notes")),
  variant("create", draft("release notes", "List the changes.")),
  variant("blank-name", draft("!!!", "List the changes.")),
  variant("invalid", draft("-invalid", "List the changes.")),
  variant("taken", draft("RV", "List the changes.")),
  variant("restored", { editorDraft: { name: REVIEW.name, scope: "global", description: "Restored description" } }),
  variant("preview-loading", { preview: "loading" }),
  variant("preview-empty", { preview: "empty" }),
  variant("preview-failed", { preview: "failed" }),
  variant("save-pending", { ...draft("release notes", "List the changes."), write: "saving" }),
  variant("save-taken", { ...draft("release notes", "List the changes."), write: "taken" }),
  variant("save-failed", { ...draft("release notes", "List the changes."), write: "failed" }),
  variant("narrow", { width: 305, snippets: [LONG, STANDUP] }),
  variant("rtl", { width: 420, locale: "ar", directory: "/repo", snippets: [LONG, STANDUP] }),
] as const;

export function snippetsPageState(id: string | null | undefined) {
  return snippetsPageStates.find((state) => state.id === id) ?? snippetsPageStates[0];
}

export function snippetsPageActions(
  fixture: Variant,
  get: () => SnippetsPageState,
  set: (patch: Partial<SnippetsPageState>) => void,
  record: (action: string, ...args: unknown[]) => void = () => {},
): SnippetsPageState {
  return {
    selectedSnippetName: fixture.selected,
    snippets: fixture.snippets,
    snippetDraft: fixture.draft,
    editorDraft: fixture.editorDraft,
    setSnippetDraft: (snippetDraft) => set({ snippetDraft }),
    setSelectedSnippet: (selectedSnippetName) => {
      record("select", selectedSnippetName);
      if (get().selectedSnippetName !== selectedSnippetName) set({ selectedSnippetName, editorDraft: null });
    },
    setHasUnsavedChanges: (changed) => record("unsaved", changed),
    setEditorDraft: (editorDraft) => {
      record("draft", editorDraft);
      set({ editorDraft });
    },
    updateSnippet: async (name, updates) => {
      record("update", name, updates);
      const { selectedSnippetName, snippets } = get();
      const nextName = updates.name ?? name;
      set({
        selectedSnippetName: selectedSnippetName === name ? nextName : selectedSnippetName,
        snippets: snippets.map((item) => item.name === name ? {
          ...item,
          name: nextName,
          filePath: item.filePath.replace(`${name}.md`, `${nextName}.md`),
          source: updates.scope ?? item.source,
          aliases: updates.aliases ?? item.aliases,
          description: updates.description ?? item.description,
          content: updates.content ?? item.content,
        } : item),
      });
      return { ok: true };
    },
    createSnippet: async (name, content, options) => {
      record("create", name, content, options);
      if (fixture.write === "saving") return new Promise(() => {});
      if (fixture.write) return { ok: false, reason: fixture.write };
      const source = options?.scope ?? "global";
      set({
        snippets: [...get().snippets, {
          name, content, source, aliases: options?.aliases ?? [], description: options?.description,
          filePath: `${source === "project" ? "/repo/.opencode" : "~/.config/opencode"}/snippets/${name}.md`,
        }],
      });
      return { ok: true };
    },
    previewSnippet: async (content) => {
      record("preview", content);
      if (fixture.preview === "loading") return new Promise(() => {});
      if (fixture.preview === "failed") throw new Error("Fixture expansion failed");
      if (fixture.preview === "empty") return "";
      return content.replace("{{branch}}", "feature/snippets");
    },
  };
}
