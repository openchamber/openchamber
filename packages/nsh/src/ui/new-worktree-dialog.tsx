import { cleanup, computed, effect, signal, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";
import type { AttachIssueRequest } from "@openchamber/sdk";

import type { ReferencePickerConfirmFailure } from "@/components/references/ReferencePickerDialog";
import { referencePickerItemKey, trackerReferenceSource } from "@/components/references/referencePickerItems";
import type { ReferencePickerSelection, ReferencePickerSource } from "@/components/references/referencePickerItems";
import { resolvePrWorktreeConfig } from "@/components/session/prWorktreeConfig";
import type { PrWorktreeSource } from "@/components/session/prWorktreeConfig";
import type { GuestAttachItem } from "@/hooks/useGuestSurfaces";
import type { GitBranch, GitWorktreeValidationResult, SourceControlReadContext } from "@/lib/api/types";
import { generateBranchSlug } from "@/lib/git/branchNameGenerator";
import { changeRequestCopy } from "@/lib/source-control/changeRequestCopy";
import { joinProjectPath } from "@/lib/source-control/projectPath";
import { unknownProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import type { SourceControlDescriptorOf } from "@/lib/source-control/providers/registry";
import { formatChangeRequestLabel } from "@/lib/source-control/providers/terminology";
import { isExternalHttpUrl } from "@/lib/url";
import { trackerPresentation } from "@/lib/trackers/presentation";
import { remoteDefaultBranches, splitBranchList } from "@/lib/worktrees/branchSearch";
import type { CreateWorktreeArgs, ProjectRef } from "@/lib/worktrees/worktreeManager";
import { resolveBranchOnTopSource, resolveDefaultSourceBranch } from "@/lib/worktrees/worktreeSourceBranchPreference";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t, translate } from "../lib/i18n";
import type { I18nKey } from "../lib/i18n";
import { select } from "../state/bind";
import { useAppLinkConfirm } from "./app-link-confirm-dialog";
import { Button } from "./button";
import { useConfirmDialog } from "./confirm-dialog";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { GuestAttachDialog } from "./guest-attach-dialog";
import { GuestIcon } from "./guest-rail-icon";
import { Icon } from "./icon";
import { icons } from "./icons";
import { Input } from "./input/input";
import { LinkedItemOpenControl } from "./linked-item-open-control";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { NewWorktreeBranchPicker } from "./new-worktree-branch-picker";
import { ProviderIcon } from "./provider-icon";
import { ReferencePickerDialog } from "./reference-picker-dialog";
import type { ReferencePickerDialogProps } from "./reference-picker-dialog";
import { SettingsRadioGroup, SettingsRadioOption } from "./settings-section";
import { toast } from "./toast";
import { TooltipContent } from "./tooltip";

type Mode = "new-branch" | "existing-branch" | "from-item";
type Descriptor = ReturnType<SourceControlDescriptorOf>;
type Draft = { branch: string; folder: string; sync: boolean };
type Validation = { branch: string | null; folder: string | null };
type Created = { path: string; branch?: string; name?: string; checkoutTrust?: () => Promise<CheckoutTrust> };
type CheckoutTrust = { actions: readonly string[]; decide: (decision: "run" | "skip") => Promise<void> };
type TrackerSource = { id: string; name: string };
type Linked =
  | { kind: "pr"; selection: ReferencePickerSelection; pr: PrWorktreeSource; context: SourceControlReadContext; title: string; url: string }
  | { kind: "issue"; selection: ReferencePickerSelection; number: number; discussion: boolean; title: string; url: string }
  | { kind: "tracker"; selection: ReferencePickerSelection; provider: string; identifier: string; title: string; url: string }
  | { kind: "guest"; guest: AttachIssueRequest; title: string; url: string };
type AttachmentFailure = { label: string; error: string };

export type NewWorktreeHost = {
  fetchBranches?: (project: ProjectRef, remote?: "live") => void;
  validate: (project: ProjectRef, args: CreateWorktreeArgs) => Promise<GitWorktreeValidationResult>;
  create: (project: ProjectRef, args: CreateWorktreeArgs) => Promise<Created>;
  attachReference?: (selection: ReferencePickerSelection, context: SourceControlReadContext | null) => Promise<AttachmentFailure | undefined>;
  attachGuest?: (guest: AttachIssueRequest) => void;
  guestBranch?: (guest: AttachIssueRequest) => string;
};

export type NewWorktreeDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  project?: ProjectRef;
  onWorktreeCreated?: (worktreePath: string, project: ProjectRef) => void;
  initialSelection?: ReferencePickerSelection;
  initialSourceBranch?: string;
  branches?: GitBranch;
  branchesFetchedAt?: number;
  isLoadingBranches?: boolean;
  rootBranch?: string | null;
  rootBranchPending?: boolean;
  usesCreateCommand?: boolean;
  repositoryContext?: SourceControlReadContext | "missing" | null;
  repositoryReady?: boolean;
  repositoryDescriptor?: Descriptor;
  descriptorOf?: SourceControlDescriptorOf;
  trackerSources?: readonly TrackerSource[];
  guestAttachItems?: readonly GuestAttachItem[];
  host?: NewWorktreeHost;
  renderReferencePicker?: (props: ReferencePickerDialogProps) => JSX.Element;
  testID?: string;
};

const EMPTY_DRAFT: Draft = { branch: "", folder: "", sync: true };
const VALID: Validation = { branch: null, folder: null };
const NO_BRANCHES = {};
const MODES = ["new-branch", "existing-branch", "from-item"] as const;
const normalizeBranch = (value: string) => value.trim().replace(/^refs\/heads\//, "").replace(/^heads\//, "").replace(/\s+/g, "-").replace(/^\/+|\/+$/g, "");
const slugifyFolder = (value: string) => normalizeBranch(value).split("/").join("-").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/-+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);

function sameAuthority(a: SourceControlReadContext | null, b: SourceControlReadContext | null) {
  return a === b || Boolean(a && b && a.provider === b.provider && a.instance === b.instance && a.directory === b.directory
    && a.repositoryId === b.repositoryId && a.accountId === b.accountId && a.bindingRevision === b.bindingRevision && a.primaryRemote === b.primaryRemote);
}

function trackerIcon(provider: string): keyof typeof icons {
  const name = trackerPresentation(provider).icon;
  return iconIsAvailable(name) ? name : "record-circle";
}

function iconIsAvailable(name: string): name is keyof typeof icons {
  return Object.hasOwn(icons, name);
}

function WorktreeField(props: { title: string; children: JSX.Element }) {
  return <View class="gap-2">
    <Text role="header" accessibilityLevel={3} class="text-[12.5px] leading-[18px] font-semibold text-foreground max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]">{props.title}</Text>
    {props.children}
  </View>;
}

export function NewWorktreeDialog(props: NewWorktreeDialogProps) {
  const projectStore = select(useProjectsStore, (state) => state.getActiveProject());
  const mobile = select(useUIStore, (state) => state.isMobile);
  const project = computed(() => props.project ?? projectStore() ?? null);
  const worktrees = select(useSessionUIStore, (state) => state.availableWorktreesByProject);
  const mode = signal<Mode>("new-branch");
  const newDraft = signal(EMPTY_DRAFT);
  const itemDraft = signal(EMPTY_DRAFT);
  const existing = signal({ branch: "", folder: "" });
  const fallback = signal("");
  const source = signal("");
  const referencePicker = signal<ReferencePickerSource | null>(null);
  const guestPicker = signal<string | null>(null);
  const linked = signal<Linked | null>(null);
  const touched = signal(false);
  const validation = signal(VALID);
  const creating = signal(false);
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  const trust = useConfirmDialog({ cancel: t("dialog.common.actions.cancel") }, part("trust"));
  const appLink = useAppLinkConfirm(part("app-link"));
  const currentDraft = () => mode() === "from-item" ? itemDraft : newDraft;
  const branch = () => mode() === "existing-branch" ? existing().branch : currentDraft()().branch;
  const folder = () => mode() === "existing-branch" ? existing().folder : currentDraft()().folder;
  const item = () => mode() === "from-item" ? linked() : null;
  const startsNew = () => mode() !== "existing-branch" && item()?.kind !== "pr";
  const folderFor = (value: string) => slugifyFolder(value) || fallback();
  const descriptor = computed(() => props.repositoryDescriptor ?? unknownProviderDescriptor(""));
  const term = () => descriptor().terminology.changeRequest;
  const itemCopy = (key: I18nKey) => translate(changeRequestCopy(key, term()));
  const context = () => props.repositoryContext === "missing" ? null : props.repositoryContext ?? null;
  const guests = computed(() => props.guestAttachItems?.filter((entry) => entry.mode === "dialog") ?? []);
  const canLink = () => Boolean(props.repositoryReady || props.trackerSources?.length || guests().length);
  const branches = computed(() => splitBranchList(props.branches?.all));
  const primaryRemote = () => context()?.primaryRemote ?? "origin";
  const defaults = computed(() => remoteDefaultBranches({ defaultBranches: props.branches?.defaultBranches, remoteBranches: branches().remoteBranches, primaryRemote: primaryRemote() }));
  const canCreate = () => !creating() && Boolean(normalizeBranch(branch()) && slugifyFolder(folder()))
    && (mode() !== "from-item" || item() !== null) && !validation().branch && !validation().folder;
  const prConfig = (selected: Extract<Linked, { kind: "pr" }>) => resolvePrWorktreeConfig(selected.pr, selected.context, props.branches?.branches ?? NO_BRANCHES);

  let pendingSelection: ReferencePickerSelection | undefined;
  let selectionRevision = 0;
  let openRevision = 0;
  cleanup(() => { selectionRevision += 1; });

  const resetValidation = () => { touched.set(false); validation.set(VALID); };
  const initialize = () => {
    openRevision += 1;
    const directory = project()?.path;
    const names = new Set((directory ? worktrees().get(directory) : [])?.map((entry) => entry.name));
    let slug = generateBranchSlug();
    for (let attempt = 1; names.has(slug) && attempt < 10; attempt += 1) slug = generateBranchSlug();
    if (names.has(slug)) slug = `${generateBranchSlug()}-${Date.now().toString(36).slice(-4)}`;
    pendingSelection = props.initialSelection;
    fallback.set(slug);
    mode.set(pendingSelection ? "from-item" : "new-branch");
    newDraft.set({ branch: slug, folder: slug, sync: true });
    itemDraft.set({ ...EMPTY_DRAFT, folder: slug });
    existing.set({ branch: "", folder: "" });
    linked.set(null);
    source.set("");
    resetValidation();
  };
  effect(() => {
    if (props.open) untracked(initialize);
    return () => { selectionRevision += 1; pendingSelection = undefined; };
  });
  effect(() => {
    const current = project();
    const fetch = props.host?.fetchBranches;
    if (props.open && current && fetch && !props.branchesFetchedAt) fetch(current);
  });
  effect(() => {
    if (!props.open || !props.branchesFetchedAt || !props.branches || source()) return;
    const list = props.branches.all;
    const remote = primaryRemote();
    const initial = props.initialSourceBranch;
    if (!initial && props.rootBranchPending) return;
    const preferred = initial
      ? resolveBranchOnTopSource(list, initial) || `remotes/${remote}/${initial}`
      : resolveDefaultSourceBranch({ branches: list, rootBranch: props.rootBranch ?? null, defaultBranch: props.branches.defaultBranches?.[remote] ?? null, remote });
    if (preferred) source.set(preferred);
  });

  const link = (next: Linked, name: string) => {
    linked.set(next);
    itemDraft.set({ branch: name, folder: folderFor(name), sync: true });
    resetValidation();
  };
  const confirmReference = async ([choice]: ReferencePickerSelection[]): Promise<ReferencePickerConfirmFailure | null> => {
    if (!choice) return null;
    const revision = ++selectionRevision;
    if (choice.source === "tracker") {
      const { item: entry, provider } = choice;
      link({ kind: "tracker", selection: choice, provider, identifier: entry.identifier, title: entry.title, url: entry.url }, `${trackerPresentation(provider).branchName(entry)}-${generateBranchSlug()}`);
      return null;
    }
    const { reference } = choice;
    const { title, url, number } = reference;
    if (reference.kind !== "pull") {
      link({ kind: "issue", selection: choice, number, title, url, discussion: reference.kind === "discussion" }, `${reference.kind}-${number}-${generateBranchSlug()}`);
      return null;
    }
    const readContext = context();
    const provider = props.descriptorOf?.(reference.provider) ?? props.repositoryDescriptor ?? unknownProviderDescriptor(reference.provider);
    const name = provider.features.branchHeads ? reference.head : `change-${number}`;
    const current = project();
    const fail = (message: string) => ({ failedKeys: [referencePickerItemKey(choice)], message });
    if (current && props.host) {
      try {
        const result = await props.host.validate(current, { mode: "new", branchName: name, worktreeName: name });
        if (revision !== selectionRevision || project()?.path !== current.path || !sameAuthority(context(), readContext)) return null;
        if (result.errors.some((error) => error.code === "branch_in_use" && !error.setupFailed)) {
          return fail(t("session.githubIntegration.validation.branchAlreadyCheckedOut"));
        }
      } catch {
        return revision === selectionRevision ? fail(t("session.githubIntegration.validation.failed")) : null;
      }
    }
    if (!readContext) return fail(itemCopy("session.newWorktree.error.changeRequestAuthorityMissing"));
    const pr = {
      number, head: reference.head, headSha: reference.headSha,
      headProject: reference.headRepo ? { owner: reference.headRepo.owner } : null,
      project: { id: reference.projectId ?? joinProjectPath(reference.sourceRepo.owner, reference.sourceRepo.repo), owner: reference.sourceRepo.owner, name: reference.sourceRepo.repo },
    };
    link({ kind: "pr", selection: choice, pr, context: readContext, title, url }, name);
    return null;
  };
  const referencePickerDialog = () => {
    const source = referencePicker();
    if (!source) return null;
    const Picker = props.renderReferencePicker ?? ReferencePickerDialog;
    return (
      <Picker open onOpenChange={(open: boolean) => { if (!open) referencePicker.set(null); }}
        source={source} purpose="worktree" selection="single" directory={project()?.path ?? null} onConfirm={confirmReference} />
    );
  };
  effect(() => {
    const authority = props.repositoryContext;
    if (!props.open || !pendingSelection) return;
    if (pendingSelection.source === "repository" && pendingSelection.reference.kind === "pull" && authority == null) return;
    const choice = pendingSelection;
    pendingSelection = undefined;
    untracked(() => void confirmReference([choice]).then((failure) => { if (failure) toast.error(failure.message); }));
  });
  effect(() => {
    const current = project();
    if (!props.open || !touched() || creating() || !current) return;
    const branchName = normalizeBranch(branch());
    const worktreeName = slugifyFolder(folder());
    const selected = item();
    const existingMode = mode() === "existing-branch";
    const host = props.host;
    let stale = false;
    const timer = setTimeout(async () => {
      const errors: Validation = {
        branch: branchName ? null : t("session.newWorktree.error.branchNameRequired"),
        folder: worktreeName ? null : t("session.newWorktree.error.worktreeDirectoryRequired"),
      };
      try {
        if (branchName && worktreeName && host) {
          const config = selected?.kind === "pr" ? prConfig(selected) : null;
          const result = await host.validate(current, {
            mode: existingMode || config ? "existing" : "new", branchName, worktreeName,
            existingBranch: config?.existingBranch ?? (existingMode ? branchName : undefined),
            expectedRevision: config?.expectedRevision, changeRequestSource: config?.changeRequestSource,
          });
          if (!result.ok) for (const error of result.errors) {
            if (error.code === "worktree_exists") errors.folder ??= error.message;
            if (error.code.startsWith("branch_")) errors.branch ??= error.message;
          }
        }
        if (!stale) validation.set(errors);
      } catch {}
    }, 300);
    return () => { stale = true; clearTimeout(timer); };
  });

  const create = async () => {
    if (!canCreate()) return;
    const current = project();
    const host = props.host;
    if (!current) { toast.error(t("session.newWorktree.error.noActiveProject")); return; }
    if (!host) { toast.error(t("session.newWorktree.error.createWorktreeFailed")); return; }
    const revision = openRevision;
    const close = props.onOpenChange;
    const onCreated = props.onWorktreeCreated;
    const selected = item();
    const branchName = normalizeBranch(branch());
    const worktreeName = slugifyFolder(folder());
    const existingMode = mode() === "existing-branch";
    const startRef = startsNew() ? source() || undefined : undefined;
    const readContext = context();
    touched.set(true);
    validation.set(VALID);
    creating.set(true);
    try {
      const config = selected?.kind === "pr" ? prConfig(selected) : null;
      const metadata = await host.create(current, {
        preferredName: branchName, mode: existingMode || config ? "existing" : "new",
        branchName: existingMode ? undefined : branchName, worktreeName, taskTitle: selected?.title, startRef,
        existingBranch: config?.existingBranch ?? (existingMode ? branchName : undefined),
        expectedRevision: config?.expectedRevision, changeRequestSource: config?.changeRequestSource,
        returnAfterDirectoryCreated: true,
      });
      if (metadata.checkoutTrust) {
        const checkout = await metadata.checkoutTrust();
        if (checkout.actions.length) {
          const run = revision === openRevision && props.open && await trust.confirm({
            title: t("session.newWorktree.trust.title"),
            message: t("session.newWorktree.trust.confirmation", { actions: checkout.actions.join("\n") }),
            action: t("session.newWorktree.trust.run"), decline: t("session.newWorktree.trust.skip"),
          });
          await checkout.decide(run ? "run" : "skip");
        }
      }
      if (revision !== openRevision) return;
      close(false);
      onCreated?.(metadata.path, current);
      const base = config?.sourceLabel ?? startRef;
      const target = `${metadata.branch || metadata.name || ""}${base ? ` ${t("session.newWorktree.fromSource", { source: base })}` : ""}`;
      toast.success(t("session.newWorktree.toast.worktreeCreated"), { description: t("session.newWorktree.toast.worktreeCreatedDescription", { target }) });
      if (selected?.kind === "guest") host.attachGuest?.(selected.guest);
      else if (selected) void host.attachReference?.(selected.selection, selected.kind === "pr" ? selected.context : readContext).then((failure) => {
        if (failure) toast.error(t("session.newWorktree.error.attachLinkedFailed", { item: failure.label }), { description: failure.error });
      });
    } catch (error) {
      toast.error(t("session.newWorktree.error.createWorktreeFailed"), { description: error instanceof Error ? error.message : undefined });
    } finally {
      creating.set(false);
    }
  };

  const field = (key: I18nKey, control: JSX.Element) => <WorktreeField title={translate(key)}>{control}</WorktreeField>;
  const setBranch = (name: string) => currentDraft().update((draft) => ({ ...draft, branch: name, folder: draft.sync ? folderFor(name) : draft.folder }));
  const setFolder = (name: string) => mode() === "existing-branch"
    ? existing.update((draft) => ({ ...draft, folder: name }))
    : currentDraft().update((draft) => ({ ...draft, folder: name, sync: false }));
  const pickGuest = (guest: AttachIssueRequest) => {
    const prefix = props.host?.guestBranch?.(guest);
    if (!prefix) return;
    link({ kind: "guest", guest, title: guest.title, url: guest.url }, `${prefix}-${generateBranchSlug()}`);
    guestPicker.set(null);
  };
  const linkedRow = (selected: Linked) => {
    const guest = selected.kind === "guest" ? guests().find((entry) => entry.id === selected.guest.providerId) : undefined;
    const label = selected.kind === "pr" ? formatChangeRequestLabel(props.descriptorOf?.(selected.context.provider) ?? descriptor(), selected.pr.number)
      : selected.kind === "guest" ? selected.guest.id : selected.kind === "tracker" ? selected.identifier
      : t(selected.discussion ? "session.newWorktree.discussionNumber" : "session.newWorktree.issueNumber", { number: selected.number });
    return <View class={`h-8 min-w-0 flex-row items-center gap-2 rounded-lg border border-edge px-2.5 ${mode() === "from-item" ? "" : "opacity-50"}`}>
      {selected.kind === "pr" ? <Icon name="git-pull-request" class="size-4 text-muted-foreground" />
        : selected.kind === "tracker" ? <Icon name={trackerIcon(selected.provider)} class="size-4 text-muted-foreground" />
        : selected.kind === "guest" ? <GuestIcon icon={guest?.icon ?? "window"} iconSrc={guest?.iconSrc} class="size-4" />
        : <ProviderIcon descriptor={descriptor()} className="size-4 text-muted-foreground" />}
      <Text class="shrink-0 text-[12px] leading-[17px] text-muted-foreground">{label}</Text>
      <Text class="min-w-0 flex-1 truncate text-[13.5px] leading-[20px] text-foreground">{selected.title}</Text>
      <LinkedItemOpenControl url={selected.url} isExternalHttpUrl={isExternalHttpUrl(selected.url)} openAppLinkWithConfirmation={appLink.open} testID={part("open-item")} />
      <View tooltip={<TooltipContent>{t("session.newWorktree.actions.unlink")}</TooltipContent>}>
        <Button testID={part("unlink")} variant="ghost" size="xs" class="size-5 px-0" disabled={mode() !== "from-item"}
          accessibilityLabel={t("session.newWorktree.actions.unlink")} onPress={() => {
            selectionRevision += 1; linked.set(null); itemDraft.set({ ...EMPTY_DRAFT, folder: fallback() });
          }}><Icon name="close" class="size-3.5" /></Button>
      </View>
    </View>;
  };
  const sourceButton = (id: string, name: string, label: string, icon: JSX.Element, open: () => void) =>
    <View tooltip={<TooltipContent>{label}</TooltipContent>}>
      <Button testID={part(id)} size="sm" variant="outline" disabled={mode() !== "from-item"} onPress={open} accessibilityLabel={label} class="h-8 gap-1.5">
        {icon}<Text class="max-w-40 truncate">{name}</Text>
      </Button>
    </View>;
  const itemPicker = () => {
    const selected = linked();
    if (selected) return linkedRow(selected);
    const provider = descriptor();
    return <View class="min-h-8 flex-row flex-wrap items-center gap-1.5">
      {props.repositoryReady ? sourceButton("repository", provider.label, t(`session.newWorktree.actions.startFromRepository.${term()}`, { provider: provider.label }), <ProviderIcon descriptor={provider} className="size-4" />, () => referencePicker.set("repository")) : null}
      {props.trackerSources?.map((entry) => sourceButton(`tracker-${entry.id}`, entry.name, t("session.newWorktree.actions.startFromTrackerItem", { provider: entry.name }), <Icon name={trackerIcon(entry.id)} class="size-4" />, () => referencePicker.set(trackerReferenceSource(entry.id))))}
      {guests().map((entry) => sourceButton(`guest-${entry.id}`, entry.name, t("session.newWorktree.actions.startFromGuest", { name: entry.name }), <GuestIcon icon={entry.icon} iconSrc={entry.iconSrc} class="size-4" />, () => guestPicker.set(entry.id)))}
    </View>;
  };
  const radio = (value: Mode) => {
    const fromItem = value === "from-item";
    const titleKey = value === "new-branch" ? "session.newWorktree.mode.newBranch" : value === "existing-branch" ? "session.newWorktree.mode.existingBranch" : "session.newWorktree.mode.fromItem";
    const hintKey = value === "new-branch" ? "session.newWorktree.start.newBranchHint" : value === "existing-branch" ? "session.newWorktree.start.existingBranchHint"
      : canLink() ? "session.newWorktree.start.fromItemHint" : "session.newWorktree.start.fromItemUnavailable";
    return <SettingsRadioOption testID={part(value)} selected={mode() === value} onSelect={() => { mode.set(value); resetValidation(); }}
      disabled={fromItem && !canLink()} label={itemCopy(titleKey)} description={itemCopy(hintKey)} />;
  };
  const choose = () => <>
    {field("session.newWorktree.start.title", <SettingsRadioGroup accessibilityLabel={t("session.newWorktree.start.title")}>{MODES.map(radio)}</SettingsRadioGroup>)}
    {canLink() ? <WorktreeField title={itemCopy("session.newWorktree.item.title")}>{itemPicker()}</WorktreeField> : null}
  </>;
  const branchControl = () => mode() === "existing-branch" ? <View class="flex-row items-center gap-1.5">
    <View class="min-w-0 flex-1">
      <NewWorktreeBranchPicker testID={part("existing-picker")} value={existing().branch} placeholder={t("session.newWorktree.chooseBranch")} title={t("session.newWorktree.selectBranch")}
        localBranches={branches().localBranches} remoteBranches={branches().remoteBranches} isLoading={Boolean(props.isLoadingBranches)} isMobile={mobile()}
        onSelect={({ value, label }: { value: string; label: string }) => { existing.set({ branch: value, folder: folderFor(label) }); touched.set(true); }} />
    </View>
    <View tooltip={<TooltipContent>{t("session.newWorktree.fetchBranches")}</TooltipContent>}>
      <Button testID={part("fetch")} variant="ghost" size="sm" class="size-8 shrink-0 px-0" disabled={!project() || !props.host?.fetchBranches || props.isLoadingBranches}
        accessibilityLabel={t("session.newWorktree.fetchBranches")} onPress={() => {
          const current = project(); if (current) props.host?.fetchBranches?.(current, "live");
        }}><Icon name={props.isLoadingBranches ? "loader-4" : "refresh"} class={`size-4 ${props.isLoadingBranches ? "animate-spin" : ""}`} /></Button>
    </View>
  </View> : <Input testID={part("branch")} value={branch()} onChange={setBranch} onBlur={() => touched.set(true)} onSubmit={create}
    disabled={mode() === "from-item" && (!item() || item()?.kind === "pr")} invalid={touched() && Boolean(validation().branch)} placeholder={t("session.newWorktree.branchNamePlaceholder")} />;
  const branchFields = () => <>
    {field(mode() === "existing-branch" ? "session.newWorktree.selectBranch" : "session.newWorktree.branchName", branchControl())}
    {field("session.newWorktree.sourceBranch", <NewWorktreeBranchPicker testID={part("base-picker")} value={startsNew() ? source() : ""}
      placeholder={startsNew() ? t("session.newWorktree.selectSourceBranchPlaceholder") : t("session.newWorktree.baseBranchNotApplicable")} title={t("session.newWorktree.selectSourceBranch")}
      localBranches={branches().localBranches} remoteBranches={branches().remoteBranches} remoteDefaults={defaults()} isLoading={Boolean(props.isLoadingBranches)} isMobile={mobile()}
      disabled={!startsNew()} onSelect={({ value }: { value: string }) => source.set(value)} />)}
    {field("session.newWorktree.worktreeDirectory", <View class="flex-row items-center gap-1.5">
      <Input testID={part("folder")} value={folder()} onChange={setFolder} onBlur={() => touched.set(true)} onSubmit={create}
        disabled={mode() === "from-item" && !item()} invalid={touched() && Boolean(validation().folder)} placeholder={t("session.newWorktree.worktreeDirectoryPlaceholder")} class="min-w-0 flex-1" />
      <View tooltip={<TooltipContent>{t("session.newWorktree.resetToMatchBranchName")}</TooltipContent>}>
        <Button testID={part("sync-folder")} variant="ghost" size="sm" class="size-8 shrink-0 px-0" disabled={mode() === "existing-branch" || currentDraft()().sync}
          accessibilityLabel={t("session.newWorktree.resetToMatchBranchName")}
          onPress={() => currentDraft().update((draft) => ({ ...draft, sync: true, folder: folderFor(draft.branch) }))}><Icon name="refresh" class="size-4" /></Button>
      </View>
    </View>)}
  </>;
  const body = () => mobile() ? <View testID={part("body")} class="min-w-0 gap-5">{choose()}{branchFields()}</View>
    : <View testID={part("body")} class="flex-row gap-10"><View class="min-w-0 flex-1 gap-5">{choose()}</View><View class="min-w-0 flex-1 gap-5">{branchFields()}</View></View>;
  const branchError = () => touched() ? validation().branch || validation().folder : null;
  const footerStatus = () => branchError() || (creating() && props.usesCreateCommand ? t("session.newWorktree.creatingWithCommand") : "");
  const footer = () => {
    return <View testID={part("footer")} class={`w-full gap-2 ${mobile() ? "flex-col" : "flex-row items-center"}`}>
      <View tooltip={footerStatus() ? <TooltipContent>{footerStatus()}</TooltipContent> : undefined} class={`min-h-4 min-w-0 flex-row items-center gap-1.5 ${mobile() ? "w-full" : "flex-1"} ${branchError() ? "text-destructive" : "text-muted-foreground"}`}>
        {branchError() ? <Icon name="error-warning" class="size-3.5 shrink-0" /> : null}<Text class="truncate text-[12px] leading-[17px]">{footerStatus()}</Text>
      </View>
      <View class={`shrink-0 flex-row gap-2 ${mobile() ? "w-full" : ""}`}>
        <Button testID={part("cancel")} variant="outline" size="sm" disabled={creating()} class={mobile() ? "flex-1" : ""} label={t("session.newWorktree.actions.cancel")} onPress={() => props.onOpenChange(false)} />
        <Button testID={part("create")} size="sm" disabled={!canCreate()} class={`gap-1.5 ${mobile() ? "flex-1" : ""}`} onPress={create}
          accessibilityLabel={t(creating() ? "session.newWorktree.actions.creating" : "session.newWorktree.actions.createWorktree")}>
          {creating() ? <Icon name="loader-4" class="size-4 animate-spin" /> : null}
          <Text>{t(creating() ? "session.newWorktree.actions.creating" : "session.newWorktree.actions.createWorktree")}</Text>
        </Button>
      </View>
    </View>;
  };
  const title = () => t("session.newWorktree.title");
  return <>
    {mobile() ? <MobileOverlayPanel testID={props.testID} open={props.open} title={title()} onClose={() => props.onOpenChange(false)} footer={footer()}>{body()}</MobileOverlayPanel>
      : <Dialog open={props.open} onOpenChange={props.onOpenChange}>
        <DialogContent testID={props.testID} class="max-w-3xl" accessibilityDescription={title()}>
          <DialogHeader><DialogTitle>{title()}</DialogTitle></DialogHeader>
          {body()}
          <DialogFooter>{footer()}</DialogFooter>
        </DialogContent>
      </Dialog>}
    {referencePickerDialog()}
    <GuestAttachDialog guestId={guestPicker()} onOpenChange={(open: boolean) => { if (!open) guestPicker.set(null); }}
      onAttach={pickGuest} onSessionStarted={() => props.onOpenChange(false)} />
    {trust.dialog}
    {appLink.dialog}
  </>;
}
