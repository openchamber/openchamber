import { useState } from "react";

import { Button } from "@/components/ui/button";
import { FileList, FileTree } from "@/components/views/diffView/DiffFileNavigation";
import { I18nProvider } from "@/lib/i18n";

import { diffFileB, diffFileNavigationStates, diffFiles } from "../../../src/ui/diff-file-navigation.states";
import type { NavigationFixtureState } from "../../../src/ui/diff-file-navigation.states";
import { PortalsInFixture } from "./portals";
import { Tag, Tagger } from "./tag";

function NavigationCase({ state }: { state: NavigationFixtureState }) {
  const [selected, setSelected] = useState<string | null>(state.selected ?? null);
  const [reviewed, setReviewed] = useState<ReadonlySet<string>>(() => new Set([diffFileB]));
  const [lastAction, setLastAction] = useState("");
  const open = (path: string) => {
    setSelected(path);
    setLastAction(`Opened ${path}`);
  };
  const mark = (path: string) => {
    const next = new Set(reviewed);
    if (!next.delete(path)) next.add(path);
    setReviewed(next);
    setLastAction(`${next.has(path) ? "Reviewed" : "Unreviewed"} ${path}`);
  };
  const tag = (root: HTMLElement) => {
    const unit = root.querySelector(`[data-testid="${state.id}"]`);
    if (state.kind === "tree") {
      unit?.querySelectorAll<HTMLElement>("[data-tree-disclosure-path]").forEach((row) => {
        const path = row.dataset.treeDisclosurePath;
        if (!path) return;
        const main = row.querySelector("button[title]");
        const directory = main?.hasAttribute("aria-expanded");
        main?.setAttribute("data-testid", `${state.id}-${directory ? "directory" : "file"}-${path}`);
        row.querySelector("button[aria-pressed]")?.setAttribute("data-testid", `${state.id}-review-${path}`);
      });
    } else {
      unit?.querySelectorAll("li > button").forEach((row) => {
        const path = row.querySelector("span.oc-ui-start-align[title]")?.getAttribute("title");
        if (path) row.setAttribute("data-testid", `${state.id}-file-${path}`);
      });
    }
  };
  const shared = { changedFiles: state.empty ? [] : diffFiles, selectedFile: selected, onSelectFile: open, reviewedPaths: reviewed };
  return (
    <div
      data-testid={`${state.id}-frame`}
      dir={state.rtl ? "rtl" : "ltr"}
      className="flex flex-col"
      style={{ width: state.width, height: 245 }}
    >
      <Tag id={state.id}>
        {state.kind === "list" ? <FileList {...shared} /> : <FileTree {...shared} onToggleReviewed={mark} />}
      </Tag>
      {lastAction ? <span data-testid={`${state.id}-action`}>{lastAction}</span> : null}
      {state.kind === "tree" && !state.empty ? (
        <Button size="xs" variant="ghost" data-testid={`${state.id}-pick`} onClick={() => setSelected(diffFileB)}>Select b.ts outside the tree</Button>
      ) : null}
      <Tagger apply={tag} />
    </div>
  );
}

export function FileListFixture() {
  return (
    <I18nProvider>
      <div className="flex w-[940px] flex-wrap items-start gap-3 bg-background p-4">
        {diffFileNavigationStates.map((state) => <NavigationCase key={state.id} state={state} />)}
        <PortalsInFixture />
      </div>
    </I18nProvider>
  );
}
