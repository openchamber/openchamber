import { Image } from "nsh";
import type { JSX } from "nsh";
import { useMemo } from "react";

import { REPOSITORY_KIND_ICONS, repositoryStateLook } from "@/components/references/referencePickerItems";
import { trackerTargetOfUrl } from "@/components/sourceBoard/openTrackerItem";
import { FALLBACK_GUEST_ICON } from "@/lib/guests/icon";
import { useRepositoryUrlMatcher } from "@/lib/source-control/repositoryUrlMatcher";
import type { RepositoryUrlMatcher } from "@/lib/source-control/repositoryUrlMatcher";
import { repositoryThread, workItem } from "@/lib/trackedItems/fromLinks";
import { useTrackedItems } from "@/lib/trackedItems/interest";
import type { TrackedItem, TrackedItemState } from "@/lib/trackedItems/model";
import { useTrackerUrlMatcher } from "@/lib/trackers/matchTrackerUrl";
import type { TrackerUrlMatcher } from "@/lib/trackers/matchTrackerUrl";
import { trackerPresentation } from "@/lib/trackers/presentation";
import { trackerStateGlyph } from "@/lib/trackers/stateLook";
import type { ContextSurfaceDescriptor } from "@/lib/surfaces/registry";
import { useTrackedRecords } from "@/stores/useTrackedItemsStore";
import { useSessionTurnActivity } from "@/sync/global-session-status";

import { useHook } from "../../state/hooks/use-hook";
import { cx } from "../../ui/class-names";
import { GuestIcon } from "../../ui/guest-rail-icon";
import { Icon } from "../../ui/icon";
import type { IconName } from "../../ui/icon";
import { SessionActivityIndicator } from "../../ui/session-activity-indicator";


const ICON_CLASS = "size-3.5";
const NO_TRACKED: TrackedItem[] = [];

const trackedItemOfLink = (url: string, urls: RepositoryUrlMatcher, trackerUrls: TrackerUrlMatcher): TrackedItem | null => {
  const tracker = trackerUrls(url);
  if (tracker) return workItem(tracker.provider, tracker.identifier, tracker.instance);
  const thread = urls.match(url);
  return thread ? repositoryThread(thread.kind, thread) : null;
};

const trackedStateLook = (record: TrackedItemState | null): { icon: IconName; color: string } | null => {
  switch (record?.type) {
    case "pull":
      return record.state ? repositoryStateLook({ kind: "pull", state: record.state.state, draft: record.state.draft }, record.state) : null;
    case "issue":
      return record.state ? repositoryStateLook({ kind: "issue", state: record.state.state }, null) : null;
    case "discussion":
      return record.state ? repositoryStateLook({ kind: "discussion", state: record.state.state, answered: record.state.answered }, null) : null;
    case "work-item":
      return record.state ? trackerStateGlyph(record.state.state.category) : null;
    default:
      return null;
  }
};

const colorClass = (cssColor: string) => {
  const name = /^var\(--([\w-]+)\)$/.exec(cssColor)?.[1];
  return name ? `text-${name}` : "";
};

export function TrackerTabIcon(props: { url: string | null; active: boolean; visible: boolean }) {
  const look = useHook(() => {
    const url = props.url;
    const urls = useRepositoryUrlMatcher();
    const trackerUrls = useTrackerUrlMatcher();
    const tracked = useMemo(() => (url ? trackedItemOfLink(url, urls, trackerUrls) : null), [trackerUrls, url, urls]);
    const followed = useMemo(() => (tracked ? [tracked] : []), [tracked]);
    useTrackedItems(props.visible ? followed : NO_TRACKED);
    const state = trackedStateLook(useTrackedRecords(followed)[0] ?? null);
    const target = url ? trackerTargetOfUrl(url, urls, trackerUrls) : null;
    if (target && state) return { icon: state.icon, color: state.color };
    const icon: IconName = !target ? "git-branch"
      : target.source === "tracker" ? trackerPresentation(target.provider).icon
        : REPOSITORY_KIND_ICONS[target.kind];
    return { icon, color: null };
  });
  return () => {
    const { icon, color } = look();
    return <Icon name={icon} class={cx(ICON_CLASS, color && !props.active ? colorClass(color) : null)} />;
  };
}

export function ChatTabIcon(props: { sessionId: string }) {
  const activity = useHook(() => useSessionTurnActivity(props.sessionId));
  return () => {
    const state = activity();
    return state ? <SessionActivityIndicator state={state} className={ICON_CLASS} /> : <Icon name="chat-4" class={ICON_CLASS} />;
  };
}

export function GuestTabIcon(props: { surface: ContextSurfaceDescriptor | undefined }) {
  return <GuestIcon icon={props.surface?.icon ?? FALLBACK_GUEST_ICON} iconSrc={props.surface?.iconSrc} resolvedSrc={props.surface?.iconSrc} class={ICON_CLASS} />;
}

export function BrowserTabIcon(props: { favicon: string }): JSX.Element {
  return props.favicon
    ? <Image src={props.favicon} accessibilityElementsHidden class="size-3.5 shrink-0 rounded-[3px] object-contain" />
    : <Icon name="global" class={ICON_CLASS} />;
}

export const browserFaviconFor = (url: string, faviconByOrigin: Record<string, string>): string => {
  try {
    return faviconByOrigin[new URL(url).origin] ?? "";
  } catch {
    return "";
  }
};
