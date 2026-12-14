import type { BrowserHistoryEntry } from "@/lib/browser/history";

export type BrowserAddressSuggestionsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    entries: readonly BrowserHistoryEntry[];
    activeIndex: number;
  };
};

const recent: readonly BrowserHistoryEntry[] = [
  { title: "Project documentation", url: "https://docs.example.com/", lastVisitedAt: 2 },
  { title: "", url: "https://preview.example.com:8443/start", lastVisitedAt: 1 },
];

export const addressAnchorHeight = 28;

export function addressFrameHeight(state: BrowserAddressSuggestionsState): number {
  const count = state.props.entries.length;
  return addressAnchorHeight + (count === 0 ? 0 : 12 + count * 42);
}

export const browserAddressSuggestionsStates: readonly BrowserAddressSuggestionsState[] = [
  { id: "browser-address-suggestions-base", width: 320, direction: "ltr", props: { entries: recent, activeIndex: -1 } },
  { id: "browser-address-suggestions-selected", width: 320, direction: "ltr", props: { entries: recent, activeIndex: 1 } },
  { id: "browser-address-suggestions-empty", width: 320, direction: "ltr", props: { entries: [], activeIndex: -1 } },
  {
    id: "browser-address-suggestions-label-fallback",
    width: 270,
    direction: "ltr",
    props: {
      entries: [
        { title: "", url: "file:///workspace/help.html", lastVisitedAt: 2 },
        { title: "", url: "about:blank", lastVisitedAt: 1 },
      ],
      activeIndex: 0,
    },
  },
  {
    id: "browser-address-suggestions-narrow",
    width: 160,
    direction: "ltr",
    props: {
      entries: [{
        title: "Documentation du projet et guide de démarrage pour les nouveaux contributeurs",
        url: "https://docs.example.com/fr/contribuer/guide-de-demarrage",
        lastVisitedAt: 1,
      }],
      activeIndex: 0,
    },
  },
  {
    id: "browser-address-suggestions-rtl",
    width: 320,
    direction: "rtl",
    props: {
      entries: [{ title: "دليل المشروع", url: "https://docs.example.com/ar/", lastVisitedAt: 1 }],
      activeIndex: -1,
    },
  },
];
