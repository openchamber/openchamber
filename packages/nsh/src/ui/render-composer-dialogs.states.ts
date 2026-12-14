import type { ComposerReference } from "@/components/chat/composer/composerReferences";
import { unknownProviderDescriptor } from "@/lib/source-control/providers/descriptor";

export const composerDialogsProject = { id: "fixture", path: "/repo", label: "Example project" };
export const composerDialogsRepository = { ...unknownProviderDescriptor("github"), label: "GitHub" };
export const composerDialogsTracker = { provider: "linear", icon: "list-unordered" as const, label: "Link a Linear issue" };
export const composerDialogsGuest = { id: "fixture", name: "Lookup in a connected service with a long name", icon: "git-branch" as const, mode: "dialog" as const };
export const composerDialogsSharedPage: Extract<ComposerReference, { kind: "shared-page" }> = {
  kind: "shared-page", shareKey: "example", receivedId: null, host: "example.test", title: "Shared report", opened: false, contextText: "",
};
export const composerDialogsPopup = { open: true, title: "Command output", content: "Example output", language: "text" };

export type ComposerDialogsBranch = "desktop" | "attachment" | "attachment-closed" | "reference" | "review" | "review-closed" | "guest" | "shared-page" | "preview" | "draft" | "space" | "worktree";

function state(branch: ComposerDialogsBranch, direction: "ltr" | "rtl" = "ltr") {
  const mobile = branch.startsWith("attachment") || branch === "draft";
  return { branch, direction, mobile, id: `render-composer-dialogs-${branch}${direction === "rtl" ? "-rtl" : ""}`, width: mobile ? (direction === "rtl" ? 300 : 380) : 620, height: 600 };
}

export const composerDialogsStates = [
  state("attachment"), state("desktop"), state("attachment-closed"), state("reference"), state("review"), state("review-closed"),
  state("guest"), state("shared-page"), state("preview"), state("draft"), state("space"), state("worktree"), state("attachment", "rtl"),
];

export const composerDialogsStateOf = (id: string) => composerDialogsStates.find((state) => state.id === id) ?? composerDialogsStates[0]!;
