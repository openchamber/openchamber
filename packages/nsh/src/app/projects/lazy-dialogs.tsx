import { loadSurface } from "../load-surface";
import type { NewWorktreeDialogHostProps } from "../worktrees/new-worktree-host";
import type { DirectoryExplorerHostProps } from "./directory-explorer-host";

export function ProjectPicker(props: DirectoryExplorerHostProps) {
  const surface = loadSurface(() => props.open, () => import("./directory-explorer-host"), () => props.onOpenChange(false));
  return <>{() => {
    const Host = surface()?.DirectoryExplorerHost;
    return Host ? <Host {...props} /> : null;
  }}</>;
}

export function WorktreeCreator(props: NewWorktreeDialogHostProps) {
  const surface = loadSurface(() => props.open, () => import("../worktrees/new-worktree-host"), () => props.onOpenChange(false));
  return <>{() => {
    const Host = surface()?.NewWorktreeDialogHost;
    return Host ? <Host {...props} /> : null;
  }}</>;
}
