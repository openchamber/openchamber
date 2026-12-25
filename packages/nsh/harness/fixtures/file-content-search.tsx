import { host, keymap, signal, Storage, View } from "nsh";
import { FileContentSearchPalette } from "../../src/ui/file-content-search/file-content-search";
import { searchDirectory, searchMatches, searchQuery } from "../../src/ui/file-content-search/file-content-search.states";
import { probe } from "../probe";

export function FileContentSearchFixture() {
  const directory = signal(searchDirectory);
  const visible = signal(true);
  const unit = host.params.unit;
  const variant = unit === "file-search-results" ? "results" : unit === "file-search-busy" ? "busy" : "idle";
  keymap.bind("mod+d", () => directory.set("/other"), { when: "always", overFocused: true });
  keymap.bind("mod+o", () => visible.set(true), { when: "always", overFocused: true });
  return (
    <View testID="fixture" class="h-full w-full bg-background">
      <FileContentSearchPalette
        visible={visible()}
        directory={directory()}
        defaultQuery={variant === "idle" ? "" : searchQuery}
        onOpenChange={(next) => { visible.set(next); probe("close")(); }}
        search={async (query, options) => {
          probe(`search:${options.directory}:${query}`)();
          void Storage.setItem("search-options", JSON.stringify(options));
          if (variant === "busy") return new Promise(() => {});
          if (options.directory !== searchDirectory) await new Promise((resolve) => setTimeout(resolve, 100));
          return { status: "ok", stopped: query === "many" ? "limit" : null, matches: query === searchQuery || query === "many" ? searchMatches.map((hit) => ({ ...hit, path: `${options.directory}/${hit.relativePath}` })) : [] };
        }}
        open={async (hit, { signal: abort }) => {
          probe(`opening:${hit.path}:${hit.line}`)();
          await new Promise((resolve) => setTimeout(resolve, 100));
          if (abort.aborted) return false;
          probe(`opened:${hit.path}:${hit.line}`)();
          return true;
        }}
      />
    </View>
  );
}
