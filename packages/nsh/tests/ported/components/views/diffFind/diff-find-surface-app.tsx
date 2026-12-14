import { cleanup, host, mount, signal, Text, View } from "nsh";

import type { DiffFindMatch } from "@/lib/diff/diffFind";

import { probe } from "../../../../../harness/probe";
import { useDiffFindSurface } from "../../../../../src/ported/components/views/diffFind/useDiffFindSurface";
import { useHook } from "../../../../../src/state/hooks/use-hook";

const matches: DiffFindMatch[] = ["a.ts", "b.ts"].map((filePath) => ({
  filePath, side: "additions", lineNumber: 1, spanStart: 0, spanLength: 6,
}));

function App() {
  const visible = signal(host.params.hidden !== "true");
  const scopeKey = signal("pr:1");
  const isOpen = signal(false);
  const index = signal(-1);
  const activeMatches = () => index() === -1 ? [] : matches;
  const surface = useHook(() => useDiffFindSurface({
    find: {
      isOpen: isOpen(),
      open: () => isOpen.set(true),
      close: () => isOpen.set(false),
      openWithQuery: (query, anchor) => {
        probe(`word:${query}:${anchor?.filePath}:${anchor?.side}:${anchor?.lineNumber}:${anchor?.spanStart}`)();
        isOpen.set(true);
        index.set(anchor?.filePath === "b.ts" ? 1 : 0);
      },
      matches: activeMatches(),
      currentMatch: matches[index()] ?? null,
      currentIndex: index(),
    },
    visible: visible(),
    scopeKey: scopeKey(),
    reveal: ({ filePath }, mounted) => probe(`reveal:${filePath}:${mounted}`)(),
    revealLocation: host.params.dedicated === "true" ? ({ filePath }) => probe(`location:${filePath}`)() : undefined,
  }));

  cleanup(host.on("diff-find", (command) => {
    switch (command) {
      case "find": probe(`find:${surface().claimFind("surface")}`)(); break;
      case "foreign-editor": probe(`find:${surface().claimFind("other-editor")}`)(); break;
      case "foreign-surface": probe(`find:${surface().claimFind("other-find-surface")}`)(); break;
      case "escape-editor": probe(`escape:${surface().claimEscape("surface-editor")}`)(); break;
      case "escape-composing": probe(`escape:${surface().claimEscape("find-bar", false, true)}`)(); break;
      case "escape": probe(`escape:${surface().claimEscape("none")}`)(); break;
      case "query": isOpen.set(true); index.set(0); break;
      case "next": index.set(1); break;
      case "word": surface().openOnWord("b.ts", { word: "needle", side: "deletions", lineNumber: 8, spanStart: 2 }); break;
      case "location": surface().scrollToLocation({ filePath: "b.ts", lineNumber: 42, side: "additions" }); break;
      case "switch": scopeKey.set("pr:2"); break;
      case "hide": visible.set(false); break;
      case "show": visible.set(true); break;
      case "a.ts":
      case "b.ts":
        surface().registerViewer(command, {
          scrollToLine: ({ lineNumber, side, align }) => {
            probe(`scroll:${command}:${lineNumber}:${side}:${align}`)();
            return true;
          },
          setFindHighlights: (items, active) => probe(`paint:${command}:${items.map((item) => item.lineNumber)}:${active}`)(),
        });
        break;
    }
  }));
  return <View><Text testID="state">{`${visible()}:${scopeKey()}:${isOpen()}:${surface().focusNonce}`}</Text></View>;
}

mount(App);
