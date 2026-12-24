import { cleanup, signal, View } from "nsh";

import { referencePickerItemKey, type ReferencePickerItem } from "@/components/references/referencePickerItems";
import { unknownProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import { unknownTrackerDescriptor } from "@/lib/trackers/descriptor";
import { useUIStore } from "@/stores/useUIStore";

import { applyLocale, locale, showLocale } from "../../src/lib/i18n";
import { emptyReferencePickerBrowser, ReferencePickerDialog, type NativeReferenceBrowser } from "../../src/ui/reference-picker-dialog";
import { choices, failureMessage, pickerDirectory, pullDetails, readError, referencePickerDialogStates, trackerDetails, type PickerState } from "../../src/ui/reference-picker-dialog.states";
import { probe } from "../probe";

function Fixture({ state }: { state: PickerState }) {
  const previousMobile = useUIStore.getState().isMobile;
  useUIStore.setState({ isMobile: state.mobile });
  cleanup(() => useUIStore.setState({ isMobile: previousMobile }));
  const localized = signal(state.variant !== "translated");
  if (state.variant === "translated") {
    const previous = locale();
    let active = true;
    void showLocale("ar").then((ready) => { if (active) localized.set(ready); });
    cleanup(() => {
      active = false;
      applyLocale(previous);
    });
  }
  const open = signal(state.open);
  const query = signal("");
  const highlight = signal<string | null>(null);
  const mobilePreview = signal<string | null>(null);
  const retained = signal<ReadonlyMap<string, ReferencePickerItem>>(new Map());
  const kind = signal<"issue" | "pull" | "discussion">("pull");
  const listFailed = signal(state.variant === "error");
  let confirmationCount = 0;
  const browser = (): NativeReferenceBrowser => {
    const base = emptyReferencePickerBrowser({ source: state.source, directory: pickerDirectory(state), mobile: state.mobile });
    const loading = state.variant === "loading";
    const disconnected = state.variant === "disconnected";
    const unsupported = state.variant === "unsupported";
    const items = loading || disconnected || unsupported || listFailed() || state.source === "repository" && kind() !== "pull" ? [] : choices(state, query());
    const active = items.find((item) => referencePickerItemKey(item) === highlight()) ?? items[0] ?? null;
    const preview = state.mobile ? items.find((item) => referencePickerItemKey(item) === mobilePreview())
      ?? retained().get(mobilePreview() ?? "") ?? null : active;
    const previewKey = preview ? referencePickerItemKey(preview) : null;
    const tracker = preview?.source === "tracker" ? trackerDetails(preview.item.id) : null;
    const showItem = (key: string) => {
      if (state.mobile) mobilePreview.set(key);
      else highlight.set(key);
    };
    return {
      ...base,
      descriptor: { ...unknownProviderDescriptor("github"), label: "GitHub", icon: { sprite: "github", filledSprite: "github-fill" } },
      trackerDescriptor: { ...unknownTrackerDescriptor("linear"), name: "Linear" },
      sourceStatus: disconnected ? "disconnected" : unsupported ? "unsupported" : "ready",
      repositoryKind: kind(),
      selectRepositoryKind: (next) => kind.set(next),
      items,
      query: query(),
      debouncedQuery: query(),
      setQuery: (next) => { query.set(next); highlight.set(null); },
      list: {
        ...base.list,
        status: loading ? "loading" : listFailed() ? "error" : "ready",
        error: listFailed() ? readError : null,
        retry: async () => listFailed.set(false),
      },
      effectiveHighlightKey: active ? referencePickerItemKey(active) : null,
      highlightedItem: active,
      previewItem: preview,
      previewKey,
      mobilePreviewKey: mobilePreview(),
      trackerDetail: tracker ? { status: "ready", value: tracker } : { status: "idle" },
      repositoryDetail: preview?.source === "repository" ? { status: "ready", value: pullDetails } : { status: "idle" },
      showItem,
      openItem: (item) => showItem(referencePickerItemKey(item)),
      closeMobilePreview: () => mobilePreview.set(null),
      handleNavigationKey: (event) => {
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp" || !active) return false;
        event.preventDefault();
        const next = items[items.indexOf(active) + (event.key === "ArrowDown" ? 1 : -1)];
        if (next) highlight.set(referencePickerItemKey(next));
        return true;
      },
    };
  };
  return (
    <View testID="fixture" class="flex-1 w-full bg-background" style={{ direction: state.variant === "translated" ? "rtl" : "ltr" }}>
      <View testID={`${state.id}-frame`} class="min-h-[580px] w-full bg-background" />
      {() => localized() ? (
        <ReferencePickerDialog
          testID={state.id}
          open={open()}
          onOpenChange={(value) => { open.set(value); probe(`open:${value}`)(); }}
          source={state.source}
          purpose={state.purpose}
          selection={state.selection}
          initialGitHubKind="pull"
          directory={pickerDirectory(state)}
          browser={browser()}
          onRetainedItemsChange={(items) => retained.set(items)}
          onConfirm={async (items) => {
            const keys = items.map(referencePickerItemKey);
            probe(`confirm:${keys.join(",")}`)();
            for (const item of items) if (item.source === "repository") probe(`diff:${item.reference.number}:${item.includeDiff}`)();
            confirmationCount += 1;
            if (state.variant === "confirming") return new Promise(() => {});
            return state.variant === "partial" && confirmationCount === 1 ? { failedKeys: ["linear:APP-29"], message: failureMessage } : null;
          }}
        />
      ) : null}
    </View>
  );
}

export function ReferencePickerDialogFixture() {
  return <Fixture state={referencePickerDialogStates[0]} />;
}

export const referencePickerDialogFixtures = referencePickerDialogStates.slice(1).map((state) => [state.id, () => <Fixture state={state} />] as const);
