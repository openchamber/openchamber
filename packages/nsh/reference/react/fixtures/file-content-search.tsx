import { useEffect, useState } from "react";
import { OpenCode } from "@opencode/client";
import { FileContentSearchPalette } from "@/components/ui/FileContentSearchPalette";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { useContextWindowStore } from "@/lib/contextWindow/store";
import { I18nProvider } from "@/lib/i18n";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { SyncProvider } from "@/sync/sync-context";
import { createWebAPIs } from "../../../../web/src/api/index";
import { searchDirectory, searchMatches, searchQuery } from "../../../src/ui/file-content-search/file-content-search.states";

const sdk = OpenCode.make({ baseUrl: "http://palette.test", fetch: () => new Promise<Response>(() => {}) });

function SearchFixture({ variant }: { variant: "idle" | "results" | "busy" }) {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [api] = useState(() => {
    const web = createWebAPIs();
    return {
      ...web,
      files: {
        ...web.files,
        searchContents: async () => variant === "busy" ? new Promise<never>(() => {}) : ({ status: "ok", matches: searchMatches, stopped: null } as const),
      },
    };
  });
  useEffect(() => {
    useSessionUIStore.setState({ currentSessionId: "ses_palette" });
    useContextWindowStore.setState({ followedDirectory: searchDirectory });
    useUIStore.setState({ isFileContentSearchOpen: true });
  }, []);
  useEffect(() => {
    if (!frame) return;
    let typed = false;
    const tag = () => {
      const popup = frame.querySelector('[data-slot="dialog-content"]');
      const input = popup?.querySelector<HTMLInputElement>('[data-slot="command-input"]');
      if (!popup || !input) return;
      if (variant !== "idle" && !typed) {
        typed = true;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, searchQuery);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      }
      if (variant === "busy" && !popup.querySelector('[data-slot="command-input-wrapper"] [role="status"]')) return;
      if (variant === "results" && !popup.querySelector('[data-slot="command-item"]')) return;
      popup.setAttribute("data-testid", "search-popup");
      popup.querySelector('[data-slot="command-input-wrapper"]')?.firstElementChild?.setAttribute("data-testid", "search-leading");
      popup.querySelectorAll('[data-slot="command-item"]').forEach((row, index) => {
        const hit = searchMatches[index];
        if (hit) row.firstElementChild?.setAttribute("data-testid", `search-hit:${hit.relativePath}:${hit.line}:${hit.column}`);
      });
      const toggles = popup.querySelectorAll('[data-slot="command-input-wrapper"] button');
      ["search-regex", "search-hidden", "search-ignored"].forEach((id, index) => toggles[index]?.setAttribute("data-testid", id));
    };
    const observer = new MutationObserver(tag);
    observer.observe(frame, { childList: true, subtree: true });
    tag();
    return () => observer.disconnect();
  }, [frame, variant]);
  return <div ref={setFrame} style={{ width: 1280, height: 800, transform: "translateZ(0)" }}>
    {frame ? <SyncProvider sdk={sdk} directory={searchDirectory}>
      <I18nProvider><TooltipProvider><RuntimeAPIContext.Provider value={api}>
        <OverlayContainerContext.Provider value={frame}><FileContentSearchPalette /></OverlayContainerContext.Provider>
      </RuntimeAPIContext.Provider></TooltipProvider></I18nProvider>
    </SyncProvider> : null}
  </div>;
}

export const FileSearchFixture = () => <SearchFixture variant="idle" />;
export const FileSearchResultsFixture = () => <SearchFixture variant="results" />;
export const FileSearchBusyFixture = () => <SearchFixture variant="busy" />;
