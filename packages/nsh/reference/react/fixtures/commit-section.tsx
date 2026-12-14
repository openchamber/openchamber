import { CommitSection } from "@/components/views/git/CommitSection";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { commitSectionStates } from "../../../src/ui/commit-section.states";
import { Tagger } from "./tag";

const noop = () => undefined;

const tagAll = (root: HTMLElement) => {
  for (const { id } of commitSectionStates) {
    const section = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
    if (!section) continue;
    const set = (element: Element | null | undefined, testID: string) => element?.setAttribute("data-testid", testID);
    set(section, id);
    if (section.tagName === "BUTTON") {
      set(section.children[0], `${id}-title`);
      set(section.children[1], `${id}-summary`);
      continue;
    }
    const header = section.firstElementChild;
    set(header?.children[0], `${id}-title`);
    set(header?.children[1], `${id}-summary`);
    const byLabel = (label: string) => section.querySelector(`button[aria-label="${label}"]`);
    set(byLabel("Collapse commit form"), `${id}-collapse`);
    set(byLabel("Generate commit message"), `${id}-generate`);
    set(byLabel("Commit"), `${id}-commit`);
    set(byLabel("Commit and sync"), `${id}-push`);
    set([...section.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Add gitmoji"), `${id}-gitmoji`);
    set(section.querySelector("div > .flex-1:empty")?.parentElement, `${id}-actions`);
  }
};

export function CommitSectionFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {commitSectionStates.map(({ id, width, direction, props }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
              <CommitSection
                {...props}
                onCommitMessageChange={noop}
                onInsertHighlights={noop}
                onGenerateMessage={noop}
                onCommit={noop}
                onCommitAndPush={noop}
                onOpenGitmojiPicker={noop}
              />
            </div>
          ))}
          <Tagger apply={tagAll} />
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
