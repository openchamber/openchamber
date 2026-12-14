import { useLayoutEffect } from "react";

import { ReleaseNotesBody } from "@/components/update/ReleaseNotesBody";
import { I18nProvider } from "@/lib/i18n";

import { releaseNotesBodyStates } from "../../../src/ui/release-notes-body.states";
import { Tag } from "./tag";

function tagParts() {
  for (const { id, notes } of releaseNotesBodyStates) {
    const root = document.querySelector(`[data-testid="${id}"]`);
    if (!root) continue;
    root.querySelectorAll("h4").forEach((heading, index) => {
      const group = notes.groups[index];
      const box = heading.parentElement;
      if (!group || !box) return;
      box.setAttribute("data-testid", `${id}-group-${group.key}`);
      box.querySelector(":scope > button")?.setAttribute("data-testid", `${id}-group-${group.key}-toggle`);
    });
    const folded = root.querySelector(":scope > p:last-child");
    if (folded?.querySelector("button")) {
      folded.setAttribute("data-testid", `${id}-folded`);
      folded.querySelector("button")?.setAttribute("data-testid", `${id}-show-all`);
    }
  }
}

function Tagging() {
  useLayoutEffect(() => {
    const observer = new MutationObserver(tagParts);
    tagParts();
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  return null;
}

export function ReleaseNotesBodyFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {releaseNotesBodyStates.map(({ id, width, direction, folded, notes }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <Tag id={id}>
              <ReleaseNotesBody notes={notes} folded={folded} />
            </Tag>
          </div>
        ))}
        <Tagging />
      </div>
    </I18nProvider>
  );
}
