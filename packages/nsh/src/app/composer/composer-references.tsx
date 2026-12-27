import { cleanup, effect, signal, untracked } from "nsh";
import type { JSX } from "nsh";
import type { AttachIssueRequest } from "@openchamber/sdk";

import { guestComposerReference, withComposerReferences, type ComposerReference } from "@/components/chat/composer/composerReferences";
import { readLinkedReferences, useDraftLinkedReferences, useLinkedReferenceDrafts } from "@/components/chat/composer/linkedReferenceDrafts";
import { resolveComposerReferenceHandoffTargets, usePendingComposerReferences } from "@/components/chat/composer/pendingComposerReferences";
import { findReferenceLinks, referenceLinkChip, referencesLinkedIn, referenceTextLink, referenceTextLinks, withMissingReferenceLinks, withoutReferenceSourceLinks } from "@/components/chat/composer/referenceLinks";
import { trackerReferenceSource, type ReferencePickerItem, type ReferencePickerSource } from "@/components/references/referencePickerItems";
import { useRepositoryAcrossProvider, useRepositoryReferenceProvider } from "@/components/references/referenceSources";
import { useAttachReferences, useReadReferenceLink, useReferenceScope } from "@/components/references/useAttachReferences";
import { useReferenceBrowser } from "@/components/references/useReferenceBrowser";
import { trackerItemLabel, useOpenTrackerItem } from "@/components/sourceBoard/openTrackerItem";
import { useGuestAttachItems } from "@/hooks/useGuestSurfaces";
import type { ChatDraftIdentity } from "@/lib/chatDraftPersistence";
import { isGuestActive } from "@/lib/guests/capabilities";
import { openGuestWithItem, useGuestDialogStore } from "@/lib/guests/dialog-store";
import { guestPanelItemOwner, useGuestItemStore } from "@/lib/guests/item-store";
import { machineGuestOfMode, machineGuestTargetOfProvider } from "@/lib/guests/machine-store";
import { openGuestSurface } from "@/lib/guests/open-surface";
import { guestPanelOpensHere } from "@/lib/guests/phone";
import { useGuestsStore } from "@/lib/guests/store";
import { nodeIdOfLocation } from "@/lib/locations/location";
import { useRepositoryUrlMatcher } from "@/lib/source-control/repositoryUrlMatcher";
import { machinePluginMode, pluginIdFromMode, pluginModeFromId } from "@/lib/surfaces/modes";
import { useTrackerUrlMatcher } from "@/lib/trackers/matchTrackerUrl";
import { trackerPresentation } from "@/lib/trackers/presentation";
import { useTrackerSources } from "@/lib/trackers/sources";
import { useUIStore } from "@/stores/useUIStore";
import { useInputStore } from "@/sync/input-store";

import { t } from "../../lib/i18n";
import { select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { captureRuntimeInstance, getRuntimeKey } from "../../state/runtime-switch";
import { isChipIcon } from "../../ui/composer/chipIcons";
import type { ComposerApi } from "../../ui/composer/Composer";
import { GuestAttachDialog } from "../../ui/guest-attach-dialog";
import { KeepAliveVisible } from "../../ui/keep-alive/keep-alive";
import { ReferencePickerDialog } from "../../ui/reference-picker-dialog";
import type { ReferencePickerDialogProps } from "../../ui/reference-picker-dialog";
import { toast } from "../../ui/toast";
import { nativeReferenceBrowser } from "../shell/source-board-body";
import type { LinkRead } from "../../ui/composer/editor-files";
import { drafts } from "./composer-host-model";
import { readReferenceLinks } from "./read-reference-links";

type Place = { target: ChatDraftIdentity | null; key: string };

const NO_ITEMS: ReadonlyMap<string, ReferencePickerItem> = new Map();

function LiveReferencePicker(props: ReferencePickerDialogProps) {
  const retained = signal(NO_ITEMS);
  const browser = useHook(() => {
    const isMobile = useUIStore((state) => state.isMobile);
    return nativeReferenceBrowser(useReferenceBrowser({
      source: props.source, directory: props.directory, directories: props.directories, isMobile, retainedItems: retained(),
    }));
  });
  return <ReferencePickerDialog {...props} browser={browser()} onRetainedItemsChange={(items) => retained.set(items)} />;
}

export function createComposerReferences(options: {
  directory: () => string;
  sessionId: () => string | null;
  workDraftId: () => string | null;
  target: () => ChatDraftIdentity | null;
  key: () => string;
  aside: () => boolean;
  pinned?: boolean;
  shell: () => boolean;
  api: () => ComposerApi | null;
}) {
  const here = (): Place => untracked(() => ({ target: options.target(), key: options.key() }));
  let mounted = true;
  cleanup(() => { mounted = false; });
  const visible = KeepAliveVisible();

  const add = (place: Place, references: readonly ComposerReference[]) => {
    if (!place.target || references.length === 0) return;
    useLinkedReferenceDrafts.getState().set(withComposerReferences(readLinkedReferences(place.target), references), place.target);
    const editor = untracked(options.api);
    if (mounted && editor && untracked(options.key) === place.key) {
      const missing = references.filter((reference) => referencesLinkedIn(editor.text(), [reference]).length === 0);
      if (missing.length > 0) editor.insertInline(missing.map(referenceTextLink).join(" "));
      return;
    }
    const saved = drafts.draft(place.key);
    drafts.edit(place.key, withMissingReferenceLinks(saved.text, references), saved.attachments);
  };

  const sources = useHook(() => {
    const scope = useReferenceScope(options.directory() || null);
    const place: Place = { target: options.target(), key: options.key() };
    const folderProvider = useRepositoryReferenceProvider(scope.directory);
    const acrossProvider = useRepositoryAcrossProvider(scope.directories);
    return {
      scope,
      provider: acrossProvider ?? folderProvider,
      attach: useAttachReferences(scope.folders, (references) => add(place, references)),
      readLink: useReadReferenceLink(scope.folders),
      urls: useRepositoryUrlMatcher(),
      trackerUrls: useTrackerUrlMatcher(),
      trackers: useTrackerSources(),
      guests: useGuestAttachItems(),
      openLink: useOpenTrackerItem(),
    };
  });

  const picker = signal<ReferencePickerSource | null>(null);
  const guestDialog = signal<{ guestId: string; item: AttachIssueRequest | null } | null>(null);

  const attachGuestIssue = (issue: AttachIssueRequest) => {
    if (untracked(options.aside)) return;
    add(here(), [guestComposerReference(issue)]);
    guestDialog.set(null);
    useGuestDialogStore.getState().close();
  };

  const pendingCount = select(usePendingComposerReferences, (state) => state.pending.length);
  const pendingIssue = select(useInputStore, (state) => state.pendingGuestIssue);
  effect(() => {
    if (!visible() || options.aside() || !options.api() || (pendingCount() === 0 && !pendingIssue())) return;
    options.key();
    queueMicrotask(() => {
      if (!mounted || untracked(options.aside)) return;
      const sessionId = untracked(options.sessionId);
      const workDraftId = untracked(options.workDraftId);
      const targets = resolveComposerReferenceHandoffTargets({
        columnPinned: options.pinned ?? false, btwActive: false, currentSessionId: sessionId, draftOpen: sessionId === null, workDraftId, runtimeKey: getRuntimeKey(), columnId: null,
      });
      add(here(), usePendingComposerReferences.getState().consumeForComposer(targets, null));
      const issue = useInputStore.getState().consumePendingGuestIssue(options.pinned ? sessionId : null);
      if (issue) attachGuestIssue(issue);
    });
  });

  const showChip = (editor: ComposerApi, reference: ComposerReference, links: readonly string[]) => {
    const chip = referenceLinkChip(reference, untracked(sources).urls);
    const icon = chip.iconHref.slice("#oc-".length);
    for (const link of links) editor.showLinkChip({ link, title: chip.label, hint: chip.title, icon: isChipIcon(icon) ? icon : "record-circle" });
  };
  const linked = useHook(() => useDraftLinkedReferences(options.target()));
  effect(() => {
    const editor = options.api();
    options.key();
    void sources().urls;
    if (!editor) return;
    for (const reference of linked()) if (reference.kind !== "shared-page") untracked(() => showChip(editor, reference, referenceTextLinks(reference)));
    for (const [link, reference] of readReferenceLinks.all()) untracked(() => showChip(editor, reference, [link]));
  });

  const readPastedLinks = (text: string): LinkRead | null => {
    if (untracked(options.shell) || untracked(options.aside)) return null;
    const { urls, trackerUrls, readLink } = untracked(sources);
    const pending = findReferenceLinks(text, urls, trackerUrls);
    if (pending.length === 0) return null;
    const sameRuntime = captureRuntimeInstance();
    const place = here();
    const done = Promise.allSettled(pending.map(({ link, target }) => readLink(target, link))).then((results) => {
      if (!sameRuntime()) return;
      const editor = mounted ? untracked(options.api) : null;
      const failed: { link: string; reason: unknown }[] = [];
      results.forEach((result, index) => {
        const { link } = pending[index];
        if (result.status === "rejected") {
          failed.push({ link, reason: result.reason });
          return;
        }
        readReferenceLinks.set(link, result.value);
        if (result.value && editor) showChip(editor, result.value, [link]);
      });
      if (place.target && editor && untracked(options.key) === place.key) {
        const answered = new Set(pending.flatMap(({ link }, index) => (results[index].status === "fulfilled" ? [link] : [])));
        const references = readLinkedReferences(place.target);
        const reconciled = withoutReferenceSourceLinks(references, answered, editor.text());
        if (reconciled !== references) useLinkedReferenceDrafts.getState().set(reconciled, place.target);
      }
      if (failed.length === 0) return;
      const { reason } = failed[0];
      toast.error(t("references.picker.error.attachFailed", {
        items: failed.map(({ link }) => trackerItemLabel(link, urls, trackerUrls) ?? link).join(", "),
        error: reason instanceof Error ? reason.message : String(reason),
      }));
    });
    return { links: pending.map(({ link }) => link), done };
  };

  const openGuestAttach = (guestId: string) => {
    if (untracked(sources).guests.find((guest) => guest.id === guestId)?.mode === "dialog") {
      guestDialog.set({ guestId, item: null });
      return;
    }
    openGuestSurface({ mode: pluginModeFromId(guestId), directory: untracked(options.directory) || null, supported: true });
  };

  const reopenMachineItem = (machine: { nodeId: string; guestId: string }, issue: AttachIssueRequest) => {
    const directory = untracked(options.directory) || null;
    const mode = machinePluginMode(machine.nodeId, machine.guestId);
    const guest = machineGuestOfMode(mode);
    if (!guest?.entry || !isGuestActive(guest) || !guestPanelOpensHere(guest) || nodeIdOfLocation(directory) !== machine.nodeId) {
      toast.info(t("chat.chatInput.toast.guestUnavailableHere"));
    } else if (openGuestSurface({ mode, directory, supported: true }).ok) {
      useGuestItemStore.getState().setPendingItem(pluginIdFromMode(mode), { ...issue, providerId: guest.id }, guestPanelItemOwner(guest, directory));
    }
  };

  const reopenGuestItem = (reference: Extract<ComposerReference, { kind: "guest" }>) => {
    const issue: AttachIssueRequest = {
      providerId: reference.providerId, id: reference.id, title: reference.title, url: reference.url, text: reference.contextText, kind: reference.thread,
    };
    if (reference.author) issue.author = reference.author;
    if (reference.head && reference.base) issue.branches = { head: reference.head, base: reference.base };
    if (reference.data !== undefined) issue.data = reference.data;
    const machine = machineGuestTargetOfProvider(issue.providerId, untracked(options.directory));
    if (machine) {
      reopenMachineItem(machine, issue);
      return;
    }
    const { guests, status } = useGuestsStore.getState();
    const installed = guests.find((entry) => entry.id === issue.providerId);
    if (!installed || !isGuestActive(installed)) {
      toast.info(t(status === "unsupported" ? "chat.chatInput.toast.guestUnavailableHere"
        : installed ? "chat.chatInput.toast.guestOff" : "chat.chatInput.toast.guestRemoved"));
    } else if (!guestPanelOpensHere(installed)) {
      toast.info(t("chat.chatInput.toast.guestNotOnPhone", { name: installed.name }));
    } else if (!installed.entry) {
      toast.info(t("chat.chatInput.toast.guestHasNoPanel"));
    } else if (untracked(sources).guests.find((guest) => guest.id === issue.providerId)?.mode === "dialog") {
      guestDialog.set({ guestId: issue.providerId, item: issue });
    } else if (!openGuestWithItem({ id: issue.providerId, attach: undefined }, issue, untracked(options.directory))) {
      toast.info(t("chat.guestLink.noProject", { name: installed.name }));
    }
  };

  const openLink = (link: string) => {
    const reference = [...untracked(linked), ...readReferenceLinks.all().values()].find((entry) => referenceTextLinks(entry).includes(link));
    if (reference?.kind === "guest") reopenGuestItem(reference);
    else untracked(sources).openLink(reference?.kind === "change-request" ? reference.url : link, untracked(options.directory) || null);
  };

  const view: JSX.Element = (
    <>
      {() => {
        const source = picker();
        return source ? (
          <LiveReferencePicker
            testID="composer-references" open source={source} purpose="attach" selection="multiple"
            directory={sources().scope.directory} directories={sources().scope.directories}
            onOpenChange={(open) => { if (!open) picker.set(null); }}
            onConfirm={(selections) => untracked(sources).attach(selections)}
          />
        ) : null;
      }}
      {() => {
        const dialog = guestDialog();
        return dialog ? (
          <GuestAttachDialog
            testID="composer-guest-attach" guestId={dialog.guestId} item={dialog.item}
            onAttach={attachGuestIssue}
            onSessionStarted={() => guestDialog.set(null)}
            onOpenChange={(open) => { if (!open) guestDialog.set(null); }}
          />
        ) : null;
      }}
    </>
  );

  return {
    view,
    readPastedLinks,
    openLink,
    pickerOpen: () => picker() !== null || guestDialog() !== null,
    openRepositoryPicker: () => picker.set("repository"),
    repositoryProvider: () => sources().provider,
    trackerPickers: () => sources().trackers.map(({ id, name }) => ({
      provider: id,
      icon: trackerPresentation(id).icon,
      label: t("chat.chatInput.actions.linkTrackerItem", { provider: name }),
      open: () => picker.set(trackerReferenceSource(id)),
    })),
    attachGuests: () => sources().guests,
    openGuestAttach,
  };
}

export type ComposerReferences = ReturnType<typeof createComposerReferences>;
