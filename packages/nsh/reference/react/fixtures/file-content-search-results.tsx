import { FileContentSearchResults } from "@/components/views/files/FileContentSearchResults";
import { I18nProvider } from "@/lib/i18n";

import { fileContentSearchResultsStates, resultRowIds } from "../../../src/ui/file-content-search-results.states";
import { Tagger } from "./tag";

export function FileContentSearchResultsFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {fileContentSearchResultsStates.map(({ id, width, direction, state, activeMatchKey }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <ul data-testid={id} className="flex w-full flex-col">
              <FileContentSearchResults state={state} activeMatchKey={activeMatchKey} onOpen={() => undefined} />
            </ul>
          </div>
        ))}
        <Tagger
          apply={(root) => {
            for (const entry of fileContentSearchResultsStates) {
              const items = [...(root.querySelector(`[data-testid="${entry.id}"]`)?.children ?? [])];
              resultRowIds(entry).forEach((rowId, index) => {
                const item = items[index];
                if (!item) return;
                item.setAttribute("data-testid", rowId);
                item.querySelector(":scope > button")?.setAttribute("data-testid", `${rowId}-button`);
              });
            }
          }}
        />
      </div>
    </I18nProvider>
  );
}
