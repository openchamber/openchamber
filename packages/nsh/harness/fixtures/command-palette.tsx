import { signal, View } from "nsh";
import { CommandPalette } from "../../src/ui/command-palette/command-palette";
import { probe } from "../probe";

export function CommandPaletteFixture() {
  const visible = signal(true);
  const commands = [
    { id: "new-session", label: "New Session", icon: "add", score: 1, select: probe("new") },
    { id: "new-worktree", label: "Quick Worktree", icon: "flashlight", score: 1, select: probe("quick-worktree") },
    { id: "new-worktree-dialog", label: "New Worktree…", icon: "worktree", score: 1, select: probe("worktree-dialog") },
    { id: "new-lead", label: "New Lead", icon: "lead", score: 1, select: probe("lead") },
    { id: "add-project", label: "Add Project", icon: "folder-add", score: 1, select: probe("add-project") },
    { id: "toggle-sidebar", label: "Toggle Sidebar", icon: "layout-left", score: 1, select: probe("sidebar") },
    { id: "toggle-terminal", label: "Toggle Terminal", icon: "terminal-box", score: 1, select: probe("terminal") },
    { id: "context-usage", label: "Show Context Usage", icon: "pie-chart", score: 1, select: probe("context") },
    { id: "open-settings", label: "Open Settings...", icon: "settings-3", score: 1, select: probe("settings") },
  ] as const;
  return <View testID="fixture" style={{ width: 840, height: 640 }} class="bg-background">
    <CommandPalette open={visible()} onOpenChange={visible.set} directory="/project"
      local={query => ({ commands: commands.filter(entry => entry.label.toLowerCase().includes(query.toLowerCase())) })}
      search={async query => ({
        groups: query === "message" ? { messages: [{ id: "message:1", label: "First matching message", score: 1, select: probe("message") }] } : {},
      })}
      labels={{
        openFiles: "Open files", commands: "Commands", settings: "Settings", sessions: "Sessions", archivedSessions: "Archived",
        files: "Files", projects: "Projects", messages: "Messages", archivedMessages: "Archived", title: "Command Palette",
        placeholder: "Search files, sessions, commands...", messagePlaceholder: "Search messages…", empty: "No results found.",
        back: "Back", allMessages: "Show all messages", loadMore: "Load more", loading: "Searching...", error: "Search failed",
        navigate: "to navigate", open: "to open", close: "to close",
      }} />
  </View>;
}
