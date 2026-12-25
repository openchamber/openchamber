import { cleanup, computed, effect, signal, Text, untracked, View, windowSize } from "nsh";
import type { JSX } from "nsh";
import { Input as NativeInput } from "nsh/base";

import type { ChangeIdPreflight } from "@/components/views/git/changeIdPreflight";
import type { GitPushReviewIntent, RepositoryChangeRequestReference, SourceControlAPI } from "@/lib/api/types";
import { changeRequestCopy } from "@/lib/source-control/changeRequestCopy";
import { joinProjectPath } from "@/lib/source-control/projectPath";
import { unknownProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import type { SourceControlDescriptorOf } from "@/lib/source-control/providers/registry";
import { formatChangeRequestReference } from "@/lib/source-control/providers/terminology";
import { prVisualStateOf } from "@/lib/source-control/prVisualState";
import type { ChangeRequest, CreateChangeRequestInput, Project, SourceControlIdentity, SourceControlReadContext } from "@/lib/source-control/types";
import type { SourceControlStatus } from "@/stores/useGitHubPrStatusStore";
import { useUIStore } from "@/stores/useUIStore";
import { pullReferenceFromChangeRequest } from "@/components/references/pullReference";

import { translate } from "../lib/i18n";
import type { I18nKey, I18nParams } from "../lib/i18n";
import { formatNumberToLocaleString } from "../lib/i18n/intl";
import { getRuntimeKey } from "../state/runtime-switch";
import { select } from "../state/bind";
import { BranchPullRequestPreview } from "./branch-pull-request-preview";
import type { BranchPullRequestPreviewProps } from "./branch-pull-request-preview";
import { Button } from "./button";
import { useConfirmDialog } from "./confirm-dialog";
import { DropdownMenu, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { FieldEdges, FIELD_SURFACE, Input } from "./input/input";
import { ReviewPushFields } from "./review-push-fields";
import { rem } from "./root-size";
import { ScrollableOverlay } from "./scrollable-overlay";
import { Select } from "./select";
import { SourceControlAccountControl } from "./source-control-account-control";
import type { SourceControlAccountControlProps } from "./source-control-account-control";
import { Spinner } from "./spinner";
import { Textarea } from "./textarea";
import { toast } from "./toast";
import { TooltipContent, TooltipView } from "./tooltip";
import { useBranchPush } from "./use-branch-push";
import type { BranchPushDeps } from "./use-branch-push";

type StatusRead = {
  status: SourceControlStatus | null;
  error?: string | null;
  isLoading?: boolean;
  isInitialStatusResolved?: boolean;
};
type BindingRead = { status: "idle" | "loading" | "ready" | "stale" | "error"; error?: unknown; readContext: SourceControlReadContext | null };
type CapabilityRead = "loading" | "available" | "unsupported" | "error";
type UpstreamRead = { project: Project; branches: readonly string[] };
type Draft = { title: string; body: string; draft: boolean; notes: string; base: string; baseChosen: boolean };
type GenerateRequest = { directory: string; base: string; head: string; context?: string; descriptor?: ReturnType<SourceControlDescriptorOf> };
type CreateRequest = Omit<CreateChangeRequestInput, "idempotencyKey">;
type RangeOptions = { directory: string; base: string; head: string; target: string; preflight: boolean };
type CreateReceipt = Awaited<ReturnType<SourceControlAPI["changeRequestCreate"]>>;
type RefreshOptions = { force?: boolean; silent?: boolean; markInitialResolved?: boolean };
type WalkthroughTarget = { directory: string; context: SourceControlReadContext; number: number; sourceRepo?: { owner: string; repo: string } };
export type PullRequestPreviewInputs = Omit<BranchPullRequestPreviewProps, "directory" | "context" | "changeRequest" | "onChanged" | "statusStack" | "reference" | "testID">;

export type PullRequestSectionHost = {
  retryBinding?: () => Promise<void>;
  retryCapabilities?: () => void;
  refresh?: (options: RefreshOptions) => Promise<void>;
  refreshProviderReads?: (identity: SourceControlIdentity, item: { owner: string; repo: string; number: number }) => Promise<void>;
  openSettings?: () => void;
  openExternal?: (url: string) => void;
  openWalkthrough?: (target: WalkthroughTarget) => void;
  onDraftKindChange?: (draft: boolean) => void;
  onRangeChange?: (range: RangeOptions) => void;
  generate?: (request: GenerateRequest) => Promise<{ title?: string; body?: string }>;
  create?: (request: CreateRequest) => Promise<CreateReceipt>;
  onCreated?: (receipt: CreateReceipt) => Promise<void>;
  addChangeId?: (directory: string, tip: string) => Promise<void>;
};

export type PullRequestSectionProps = {
  directory: string;
  branch: string;
  baseBranch: string;
  trackingBranch?: string;
  ahead?: number;
  remoteBranches?: readonly string[];
  onGeneratedDescription?: () => void;
  repositoryHost?: SourceControlIdentity | null;
  descriptorOf?: SourceControlDescriptorOf;
  descriptorRegistered?: (provider: string) => boolean;
  binding?: BindingRead;
  branchStatus?: StatusRead;
  authChecked?: boolean;
  connected?: boolean;
  hostAuthChecked?: boolean;
  capabilities?: CapabilityRead;
  detectedUpstream?: UpstreamRead | null;
  parentChangeRequest?: ChangeRequest | null;
  singleCommitTitle?: string | null;
  changeIdPreflight?: ChangeIdPreflight | null;
  isVSCode?: boolean;
  preferDraft?: boolean;
  branchPush?: BranchPushDeps;
  listedPull?: RepositoryChangeRequestReference | null;
  preview?: PullRequestPreviewInputs;
  account?: Pick<SourceControlAccountControlProps, "status" | "descriptor" | "onSwitchAccount">;
  host?: PullRequestSectionHost;
  scrollerID?: string;
  testID?: string;
};

const NO_STATUS: StatusRead = { status: null };
const EMPTY_BRANCHES: readonly string[] = [];
const snapshots = new Map<string, Draft>();
const LABEL = "text-[13.5px] leading-[20px]";
const META = "text-[12.5px] leading-[18px] text-muted-foreground";
const MICRO = "text-[12px] leading-[17px] text-muted-foreground";
const ICONS = {
  draft: "git-pr-draft", merged: "git-merge", closed: "git-close-pull-request", blocked: "git-pull-request", open: "git-pull-request",
} satisfies Record<ReturnType<typeof prVisualStateOf>, IconName>;
const COLORS = { draft: "text-pr-draft", merged: "text-pr-merged", closed: "text-pr-closed", blocked: "text-pr-blocked", open: "text-pr-open" };

const normalizeBranch = (value: string) => value.trim().replace(/^(?:refs\/heads\/|heads\/|remotes\/)/, "");
const branchTitle = (value: string) => value.replace(/^refs\/heads\//, "").replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim().replace(/\b\w/g, (letter) => letter.toUpperCase());
const contextKey = (value: SourceControlReadContext | null) => JSON.stringify(value && [value.provider, value.instance, value.directory, value.repositoryId, value.accountId, value.bindingRevision, value.primaryRemote]);

function remoteBranchName(value: string, remote: string | null) {
  const name = normalizeBranch(value);
  if (!name || name.includes("->")) return "";
  if (remote) return name.startsWith(`${remote}/`) ? name.slice(remote.length + 1).trim() : "";
  return name.slice(name.indexOf("/") + 1);
}

function checkColor(state: string) {
  if (state === "success") return "bg-status-success";
  if (state === "failure") return "bg-status-error";
  if (state === "pending") return "bg-status-warning";
  return "bg-muted-foreground/40";
}

function Hint(props: { label: string; children: JSX.Element }) {
  return <TooltipView tooltip={<TooltipContent sideOffset={8}>{props.label}</TooltipContent>}>{props.children}</TooltipView>;
}

type ScopeProps = { input: PullRequestSectionProps; directory: string; branch: string; scope: string };

const statusProjectOf = (status: SourceControlStatus | null, identity: SourceControlIdentity | null) => {
  if (status?.project) return status.project;
  if (!status?.repo || !identity) return null;
  return { ...identity, ...status.repo, name: status.repo.repo, id: joinProjectPath(status.repo.owner, status.repo.repo) };
};

export function liveChangeRequestOf(status: SourceControlStatus | null, identity: SourceControlIdentity | null): ChangeRequest | null {
  const current = status?.changeRequest ?? status?.pr ?? null;
  if (!current || current.state !== "open") return null;
  if (status?.changeRequest?.state === "open") return status.changeRequest;
  const repo = statusProjectOf(status, identity);
  return repo && identity ? {
    ...identity, ...current,
    id: `${joinProjectPath(repo.owner, repo.name)}#${current.number}`,
    project: { ...identity, id: repo.id, owner: repo.owner, name: repo.name, url: repo.url ?? "" },
  } : null;
}

function ScopedPullRequest({ input, directory, branch, scope }: ScopeProps) {
  const initial = snapshots.get(scope);
  const form = signal<Draft>(initial ?? { title: branchTitle(branch), body: "", draft: input.preferDraft ?? false, notes: "", base: normalizeBranch(input.baseBranch), baseChosen: false });
  const generating = signal(false);
  const creating = signal(false);
  const refreshing = signal(false);
  const notesOpen = signal(false);
  const topic = signal("");
  const hashtags = signal("");
  const privateChange = signal(false);
  const actionWidth = signal(0);
  const mobile = select(useUIStore, (state) => state.isMobile);
  const part = (name: string) => input.testID ? `${input.testID}-${name}` : undefined;
  const confirm = useConfirmDialog({ cancel: translate("dialog.common.actions.cancel") }, part("confirm"));
  const branchPush = useBranchPush(directory, branch, {
    get startOperation() { return input.branchPush?.startOperation; },
    get preparePush() { return input.branchPush?.preparePush; },
    get reviewPush() { return input.branchPush?.reviewPush; },
    get classifyFailure() { return input.branchPush?.classifyFailure; },
    get publishContext() { return input.branchPush?.publishContext; },
    get onPublishSelect() { return input.branchPush?.onPublishSelect; },
    get confirmDialog() { return input.branchPush?.confirmDialog; },
    get contributorCandidates() { return input.branchPush?.contributorCandidates; },
    get onContributorSelect() { return input.branchPush?.onContributorSelect; },
  });
  let mounted = true;
  cleanup(() => { mounted = false; });

  const readContext = () => input.binding?.readContext ?? null;
  const descriptor = (provider?: string | null) => input.descriptorOf?.(provider) ?? unknownProviderDescriptor(provider ?? "");
  const hostDescriptor = () => descriptor(input.repositoryHost?.provider);
  const byPush = computed(() => hostDescriptor().features.createByPush);
  const text = (key: I18nKey, params?: I18nParams) => translate(changeRequestCopy(key, hostDescriptor().terminology.changeRequest), params);
  const canShow = () => Boolean(directory && branch && input.baseBranch && (branch !== input.baseBranch || input.detectedUpstream || byPush()));
  const read = () => input.branchStatus ?? NO_STATUS;
  const status = () => input.connected ? read().status : null;
  const statusError = () => input.binding?.error ? text("settings.sourceControl.instance.status.operationFailed") : read().error ?? null;
  const pr = () => status()?.changeRequest ?? status()?.pr ?? null;
  const historical = () => pr()?.state === "merged" || pr()?.state === "closed";
  const identity = () => status()?.identity ?? readContext();
  const noticeIdentity = () => identity() ?? input.repositoryHost ?? null;
  const provider = () => noticeIdentity() ? descriptor(noticeIdentity()?.provider).label : null;
  const upstream = () => input.detectedUpstream?.project ?? null;
  const remote = () => readContext()?.primaryRemote ?? null;
  const project = computed(() => statusProjectOf(status(), identity()));
  const connected = () => Boolean(status()?.connected);
  const disconnected = () => Boolean((identity() && input.authChecked && status()?.connected === false)
    || (!readContext() && input.repositoryHost && input.binding?.status === "ready" && input.hostAuthChecked));
  const checks = () => status()?.ci?.summary ?? status()?.checks ?? null;
  const repoUrl = () => upstream()?.url || project()?.url || null;
  const needsPush = computed(() => byPush() ? status()?.localRevision?.uploadedAs === null : !input.trackingBranch || (input.ahead ?? 0) > 0);
  const rangeBase = () => upstream()?.defaultBranchSha || (remote() ? `${remote()}/${form().base}` : form().base);
  const baseBranches = computed(() => {
    const selectedRemote = upstream() ? null : remote();
    const names = new Set((input.remoteBranches ?? EMPTY_BRANCHES).map((value) => remoteBranchName(value, selectedRemote)));
    for (const value of input.detectedUpstream?.branches ?? EMPTY_BRANCHES) names.add(value);
    names.add(normalizeBranch(input.baseBranch));
    names.add(normalizeBranch(form().base));
    names.delete("");
    names.delete("HEAD");
    return [...names].sort((a, b) => a.localeCompare(b));
  });
  effect(() => {
    const defaultBase = upstream()?.defaultBranch || normalizeBranch(input.baseBranch);
    untracked(() => {
      if (!form().baseChosen && defaultBase) form.update((previous) => ({ ...previous, base: defaultBase }));
    });
  });
  effect(() => {
    const subject = input.singleCommitTitle?.trim();
    if (subject && form().title === branchTitle(branch)) form.update((previous) => ({ ...previous, title: subject }));
  });
  effect(() => {
    if (directory && branch) snapshots.set(scope, form());
  });
  effect(() => {
    const base = rangeBase();
    const head = branch;
    const target = form().base;
    const preflight = byPush() && canShow();
    if (directory && head && base) untracked(() => input.host?.onRangeChange?.({ directory, base, head, target, preflight }));
  });
  const setBase = (base: string) => form.update((previous) => ({ ...previous, base, baseChosen: true }));
  const draftKind = (draft: boolean) => {
    form.update((previous) => ({ ...previous, draft }));
    input.host?.onDraftKindChange?.(draft);
  };
  const refresh = (options: RefreshOptions = {}) => input.host?.refresh?.(options) ?? Promise.resolve();
  const pinRefreshed = () => {
    const host = input.host;
    return () => host?.refresh?.({ force: true, silent: true, markInitialResolved: true }) ?? Promise.resolve();
  };
  const manualRefresh = async () => {
    const host = input.host;
    if (refreshing() || read().isLoading || !host?.refresh) return;
    const current = pr();
    const owner = identity();
    const repo = status()?.repo;
    const started = Date.now();
    refreshing.set(true);
    try {
      await refresh({ force: true });
      if (current && repo && owner) await host.refreshProviderReads?.(owner, { owner: repo.owner, repo: repo.repo, number: current.number }).catch(() => undefined);
    } finally {
      const remaining = 600 - (Date.now() - started);
      if (remaining > 0) await new Promise<void>((resolve) => setTimeout(resolve, remaining));
      if (mounted) refreshing.set(false);
    }
  };
  const generate = async () => {
    if (!input.host?.generate || !directory || generating() || creating()) return;
    const data: GenerateRequest = { directory, base: rangeBase(), head: branch };
    const current = readContext();
    if (current) data.descriptor = descriptor(current.provider);
    if (form().notes) data.context = form().notes;
    generating.set(true);
    try {
      const next = await input.host.generate(data);
      if (!mounted) return;
      form.update((previous) => ({ ...previous, title: next.title?.trim() || previous.title, body: next.body?.trim() || previous.body }));
      input.onGeneratedDescription?.();
    } catch (error) {
      if (mounted) toast.error(text("gitView.pr.toast.generateDescriptionFailed"), { description: error instanceof Error ? error.message : String(error) });
    } finally {
      if (mounted) generating.set(false);
    }
  };
  const createDisabled = () => creating() || !connected() || input.capabilities !== "available"
    || !form().base.trim() || (!upstream() && form().base.trim() === branch);
  const create = async () => {
    const submit = input.host?.create;
    if (createDisabled() || !submit) return;
    const { title, body, draft, base } = form();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) { toast.error(text("gitView.pr.toast.titleRequired")); return; }
    const target = upstream() ?? project();
    const context = readContext();
    if (!context || !target) {
      toast.error(text("gitView.pr.toast.createPrFailed"), { description: statusError() ?? text("gitView.pr.statusUnavailable") });
      return;
    }
    const request: CreateRequest = {
      ...context,
      target: { project: { owner: target.owner, name: target.name }, head: branch, base: base.trim() },
      title: trimmedTitle, draft,
    };
    if (body.trim()) request.body = body;
    if (upstream()) request.headRemote = context.primaryRemote;
    else request.remote = context.primaryRemote;
    const runtime = getRuntimeKey();
    creating.set(true);
    try {
      if (needsPush() && !await branchPush.push()) return;
      if (!mounted || getRuntimeKey() !== runtime || contextKey(readContext()) !== contextKey(context)) return;
      const receipt = await submit(request);
      if (!mounted || getRuntimeKey() !== runtime || contextKey(readContext()) !== contextKey(context)) return;
      if (receipt.result.stacked === false) toast.warning(text("stacks.toast.createdNotStacked"), { description: text("stacks.toast.createdNotStackedDescription", { base: request.target.base }) });
      else toast.success(text(receipt.result.stacked ? "stacks.toast.createdStacked" : "gitView.pr.toast.prCreated"));
      await input.host?.onCreated?.(receipt);
    } catch (error) {
      if (mounted) toast.error(text("gitView.pr.toast.createPrFailed"), { description: error instanceof Error ? error.message : String(error) });
    } finally {
      if (mounted) creating.set(false);
    }
  };
  const reviewDisabled = () => {
    const preflight = input.changeIdPreflight;
    return creating() || !connected() || !form().base.trim() || preflight?.status !== "ready" || preflight.commits === 0 || preflight.missing !== "none";
  };
  const pushReview = async (review: GitPushReviewIntent, uploaded: boolean) => {
    if (creating()) return;
    creating.set(true);
    try {
      if (!await branchPush.pushForReview(review) || !mounted) return;
      toast.success(text(uploaded ? "gitView.change.push.toast.uploaded" : "gitView.change.push.toast.pushed"));
      await refresh({ force: true });
    } finally {
      if (mounted) creating.set(false);
    }
  };
  const startReview = () => {
    if (reviewDisabled()) return;
    const request: GitPushReviewIntent = { target: form().base.trim(), wip: form().draft, private: privateChange() };
    if (topic().trim()) request.topic = topic().trim();
    const tags = hashtags().split(/[\s,]+/).filter(Boolean);
    if (tags.length) request.hashtags = tags;
    void pushReview(request, false);
  };
  const addChangeId = async () => {
    const preflight = input.changeIdPreflight;
    const amend = input.host?.addChangeId;
    if (!amend || preflight?.status !== "ready" || !preflight.tip) return;
    const accepted = await confirm.confirm({
      title: text("gitView.change.changeId.confirmTitle"), message: text("gitView.change.changeId.confirmMessage"), action: text("gitView.change.changeId.add"),
    });
    if (!accepted || !mounted) return;
    try {
      await amend(directory, preflight.tip);
      if (mounted) toast.success(text("gitView.change.changeId.toast.added"));
    } catch (error) {
      if (mounted) toast.error(text("gitView.change.changeId.toast.failed"), { description: error instanceof Error ? error.message : String(error) });
    }
  };
  const nameOnProvider = () => provider() ? text("gitView.pr.actions.openOnProviderAria", { provider: provider() }) : text("gitView.header.openPullRequest");
  const refreshButton = (id = "refresh") => <Hint label={text("gitView.pr.actions.refresh")}>
    <Button size="sm" variant="ghost" testID={part(id)} class="size-7 px-0" disabled={read().isLoading || refreshing()}
      accessibilityLabel={text("gitView.pr.actions.refreshAria")} onPress={manualRefresh}>
      <Icon name={read().isLoading || refreshing() ? "loader-4" : "refresh"} class={read().isLoading || refreshing() ? "animate-spin text-muted-foreground" : "text-muted-foreground"} />
    </Button>
  </Hint>;
  const repoButton = (url: string, compact: boolean) => <Hint label={text("gitView.pr.actions.repo")}>
    <Button size="sm" variant={compact ? "ghost" : "outline"} testID={part("repo")} class={compact ? "size-7 px-0" : ""}
      accessibilityLabel={text("gitView.pr.actions.repo")} onPress={() => input.host?.openExternal?.(url)}>
      <Icon name="external-link" class={compact ? "text-muted-foreground" : ""} />
      {compact ? null : <Text>{text("gitView.pr.actions.repo")}</Text>}
    </Button>
  </Hint>;
  const visual = () => {
    const request = pr();
    return request ? prVisualStateOf({ state: request.state, draft: request.draft, mergeable: request.mergeable, mergeableState: request.mergeableState, checksState: checks()?.state }) : "open";
  };
  const openWalkthrough = () => {
    const context = readContext();
    const current = pr();
    const repo = project();
    if (context && current) input.host?.openWalkthrough?.({ directory, context, number: current.number, sourceRepo: repo ? { owner: repo.owner, repo: repo.name } : undefined });
  };
  const requestHeader = (request: NonNullable<ReturnType<typeof pr>>) => {
    const ci = checks();
    const connectedRemote = remote();
    const tracking = input.trackingBranch?.split("/")[0];
    const pieces = [
      text(request.state === "merged" ? "sessions.sidebar.group.pr.status.merged" : request.state === "closed" ? "sessions.sidebar.group.pr.status.closed" : request.draft ? "sessions.sidebar.group.pr.status.draft" : "sessions.sidebar.group.pr.status.open"),
      request.state === "open" && request.mergeable === false ? text("gitView.pr.notMergeable") : null,
      request.state === "open" && request.mergeableState && request.mergeableState !== "unknown" ? request.mergeableState : null,
    ].filter(Boolean);
    return <View testID={part("header")} class="gap-1 border-b border-edge-muted py-3">
      <View class="flex-row items-start justify-between gap-2">
        <View class="min-w-0 flex-row items-center gap-2">
          <Hint label={nameOnProvider()}>
            <Button variant="outline" size="xs" testID={part("open")} accessibilityLabel={nameOnProvider()} onPress={() => input.host?.openExternal?.(request.url)}>
              <Icon name={ICONS[visual()]} class={COLORS[visual()]} />
              <Text>{provider() ? text("gitView.pr.actions.openOnProvider", { provider: provider() }) : text("gitView.header.openPullRequest")}</Text>
            </Button>
          </Hint>
          <Text role="header" accessibilityLevel={3} class="min-w-0 truncate text-[15px] font-semibold text-foreground">{text("gitView.pullRequest.title")}</Text>
          <Text class={`truncate ${META}`}>{formatChangeRequestReference(descriptor(identity()?.provider), request.number)}</Text>
        </View>
        {refreshButton("refresh-header")}
      </View>
      <View class="min-w-0 flex-row items-center justify-between gap-2" onLayout={({ bounds }) => actionWidth.set(bounds.size.width)}>
        <View class={`min-w-0 flex-row flex-wrap items-center gap-x-2 gap-y-1 ${MICRO}`}>
          <Text class={COLORS[visual()]}>{pieces.join(" · ")}</Text>
          {ci ? <View class="flex-row items-center gap-1.5">
            <View class={`size-2 rounded-full ${checkColor(ci.state)}`} />
            <Text>{ci.total > 0 ? `${formatNumberToLocaleString(ci.success)}/${formatNumberToLocaleString(ci.total)}` : ci.state} {text("gitView.pr.checks.label")}</Text>
          </View> : null}
          {tracking && connectedRemote && tracking !== connectedRemote ? <Text class="min-w-0 truncate">{tracking} → {connectedRemote}</Text> : null}
        </View>
        {!mobile() && !input.isVSCode && windowSize().width >= 768 && readContext() && input.descriptorRegistered?.(readContext()?.provider ?? "") ? <Hint label={text("contextTooltips.git.walkthrough")}>
          <Button variant="outline" size="sm" testID={part("walkthrough")} class="gap-1.5 px-2" accessibilityLabel={text("walkthrough.action.open")} onPress={openWalkthrough}>
            <Icon name="route" />{actionWidth() > rem(30) ? <Text>{text("walkthrough.action.open")}</Text> : null}
          </Button>
        </Hint> : null}
      </View>
    </View>;
  };

  const notices = () => <>
    {input.capabilities === "error" ? <View testID={part("capability-error")} class="gap-2 rounded-md bg-status-error-background p-3">
      <Text class={`${LABEL} text-status-error`}>{text("gitView.pr.capabilitiesUnavailable")}</Text>
      <Button variant="outline" size="sm" testID={part("retry-capabilities")} class="self-start" label={text("settings.sourceControl.transport.retry")} onPress={() => input.host?.retryCapabilities?.()} />
    </View> : null}
    {disconnected() && provider() ? <View testID={part("disconnected")} class="gap-2">
      <Text class={META}>{text("gitView.pr.providerNotConnected", { provider: provider() })}</Text>
      <Button variant="outline" size="sm" testID={part("settings")} class="self-start" label={text("gitView.pr.actions.openSettings")} onPress={() => input.host?.openSettings?.()} />
    </View> : null}
    {statusError() ? <View testID={part("status-error")} class="gap-2">
      <Text class={LABEL}>{text("gitView.pr.statusUnavailable")}</Text>
      <Text class={`${META} break-words`}>{statusError()}</Text>
      {input.binding?.error ? <Button variant="outline" size="sm" testID={part("retry-binding")} class="self-start" disabled={input.binding?.status === "loading"}
        label={text("settings.sourceControl.transport.retry")} onPress={() => void input.host?.retryBinding?.()} /> : null}
      {repoUrl() ? repoButton(repoUrl() ?? "", false) : null}
    </View> : null}
  </>;
  const history = (request: NonNullable<ReturnType<typeof pr>>) => <View testID={part("history")} class="min-w-0 flex-row items-center gap-2 rounded-md bg-tile-inset px-2.5 py-2">
    <Icon name={ICONS[visual()]} class={COLORS[visual()]} />
    <Text class={`min-w-0 flex-1 ${MICRO}`}>{request.state === "merged" ? text("gitView.pr.history.merged", { number: request.number, base: request.base || form().base }) : text("gitView.pr.history.closed", { number: request.number })}</Text>
    <Hint label={nameOnProvider()}>
      <Button variant="ghost" size="xs" testID={part("history-open")} accessibilityLabel={nameOnProvider()} onPress={() => input.host?.openExternal?.(request.url)}><Icon name="external-link" class="size-3.5" /></Button>
    </Hint>
  </View>;
  const baseControl = () => <View class="min-w-0 flex-row items-center gap-1.5">
    <Icon name="git-pull-request" class="text-muted-foreground" />
    <View class="min-w-0" style={{ direction: "ltr" }}><Text class={`truncate ${LABEL}`}>{branch}</Text></View>
    <Icon name="arrow-right" class="size-3.5 text-muted-foreground rtl:rotate-180" />
    {upstream() ? <Text class={`min-w-0 shrink truncate ${META}`}>{joinProjectPath(upstream()?.owner ?? "", upstream()?.name ?? "")}</Text> : null}
    {baseBranches().length ? <Hint label={text("gitView.pr.field.baseBranch")}>
      <Select testID={part("base")} label={text("gitView.pr.field.baseBranch")} value={form().base} placeholder={text("gitView.pr.placeholder.selectBaseBranch")}
        options={baseBranches().map((value) => ({ value, title: value }))} onValueChange={setBase} />
    </Hint> : <Input testID={part("base-input")} value={form().base} onChange={setBase} size="compact" class="w-32" placeholder={text("gitView.pr.placeholder.main")} label={text("gitView.pr.field.baseBranch")} />}
    <View class="ms-auto shrink-0 flex-row items-center gap-0.5">{repoUrl() ? repoButton(repoUrl() ?? "", true) : null}{refreshButton()}</View>
  </View>;
  const descriptionFields = () => <>
    <View class="gap-1">
      <Text class={MICRO}>{text("gitView.pr.field.title")}</Text>
      <Input testID={part("title")} value={form().title} onChange={(title) => form.update((previous) => ({ ...previous, title }))}
        label={text("gitView.pr.field.title")} placeholder={text("gitView.pr.placeholder.title")} />
    </View>
    <View class="gap-1">
      <View class="flex-row items-center justify-between gap-2">
        <Text class={MICRO}>{text("gitView.pr.field.description")}</Text>
        <View class="flex-row items-center">
          <Hint label={text("contextTooltips.git.generateDescription")}>
            <Button variant="ghost" size="xs" testID={part("generate")} class="rounded-e-none" onPress={generate} disabled={generating() || creating()}>
              <Icon name={generating() ? "loader-4" : "ai-generate-2"} class={generating() ? "size-3.5 animate-spin" : "size-3.5 text-primary"} />
              <Text>{text("gitView.commit.generate")}</Text>
            </Button>
          </Hint>
          <DropdownMenu align="end" contentClass="w-60" trigger={<Button variant="ghost" size="xs" testID={part("generate-options")}
            class="rounded-s-none px-1" disabled={generating() || creating()} accessibilityLabel={text("gitView.pr.generate.optionsAria")}><Icon name="arrow-down-s" class="size-3.5" /></Button>}>
            <DropdownMenuItem testID={part("with-notes")} icon="sticky-note" label={text("gitView.pr.generate.withNotes")} onSelect={() => notesOpen.set(true)} />
          </DropdownMenu>
        </View>
      </View>
      {notesOpen() || form().notes.trim() ? <View class="relative">
        <View class={`${FIELD_SURFACE} min-h-[72px]`}>
          <FieldEdges radius={7} />
          <NativeInput testID={part("notes")} autoFocus={notesOpen() && !form().notes} multiline value={form().notes}
            onChange={({ value: notes }) => form.update((previous) => ({ ...previous, notes }))}
            class="min-h-[72px] w-full bg-transparent py-2 ps-3 pe-9 text-[14px] leading-[21px] text-foreground"
            placeholder={text("gitView.pr.placeholder.additionalContext")} accessibilityLabel={text("gitView.pr.generate.notesAria")} />
        </View>
        <View class="absolute end-1.5 top-1.5">
          <Hint label={text("gitView.pr.generate.removeNotesAria")}>
            <Button size="xs" variant="ghost" testID={part("remove-notes")} class="size-6 px-0" accessibilityLabel={text("gitView.pr.generate.removeNotesAria")}
              onPress={() => { notesOpen.set(false); form.update((previous) => ({ ...previous, notes: "" })); }}><Icon name="close" class="size-3.5" /></Button>
          </Hint>
        </View>
      </View> : null}
      <Textarea testID={part("description")} value={form().body} onChange={(body) => form.update((previous) => ({ ...previous, body }))}
        class="min-h-[140px]" placeholder={text("gitView.pr.placeholder.whatChanged")} accessibilityLabel={text("gitView.pr.field.description")} />
    </View>
  </>;
  const createLabel = () => text(needsPush() ? form().draft ? "gitView.pr.actions.pushAndCreateDraftPr" : "gitView.pr.actions.pushAndCreatePr"
    : form().draft ? "gitView.pr.actions.createDraftPr" : "gitView.pr.actions.createPr");
  const createTools = () => <View class="flex-row justify-end">
    {byPush() ? <Hint label={text("contextTooltips.git.pushForReview")}>
      <Button size="sm" testID={part("push-review")} onPress={startReview} disabled={reviewDisabled()}>
        <Icon name={creating() ? "loader-4" : "upload-2"} class={creating() ? "animate-spin" : ""} /><Text>{text("gitView.change.push.forReview")}</Text>
      </Button>
    </Hint> : <View class="flex-row items-center">
      <Hint label={text("contextTooltips.git.createChangeRequest")}>
        <Button size="sm" testID={part("create")} accessibilityLabel={createLabel()} class="rounded-e-none gap-2" disabled={createDisabled()} onPress={create}>
          <Icon name={creating() ? "loader-4" : form().draft ? "git-pr-draft" : "git-pull-request"} class={creating() ? "animate-spin" : ""} />
          <Text>{createLabel()}</Text>
        </Button>
      </Hint>
      <DropdownMenu align="end" contentClass="w-56" trigger={<Button size="sm" testID={part("create-kind")} accessibilityLabel={text("gitView.pr.createKindAria")}
        disabled={creating()} class="rounded-s-none border-s-0 px-1.5"><Icon name="arrow-down-s" /></Button>}>
        <DropdownMenuRadioGroup value={form().draft ? "draft" : "ready"} onValueChange={(value) => draftKind(value === "draft")}>
          <DropdownMenuRadioItem testID={part("ready")} value="ready" closeOnSelect label={text("gitView.pr.actions.createPr")} />
          <DropdownMenuRadioItem testID={part("draft")} value="draft" closeOnSelect label={text("gitView.pr.actions.createDraftPr")} />
        </DropdownMenuRadioGroup>
      </DropdownMenu>
    </View>}
  </View>;
  const unpushed = () => !input.trackingBranch ? text("gitView.pr.unpushed.unpublished") : input.ahead === 1
    ? text("gitView.pr.unpushed.one") : text("gitView.pr.unpushed.many", { count: input.ahead ?? 0 });
  const creationForm = () => <View testID={part("form")} class="gap-3">
    {pr() && historical() ? history(pr()!) : null}
    {baseControl()}
    {input.parentChangeRequest ? <View class={`min-w-0 flex-row items-center gap-1.5 ${MICRO}`}>
      <Icon name="stack" class="size-3.5" />
      <Text class="truncate">{text("stacks.create.stacksOn", { reference: formatChangeRequestReference(descriptor(readContext()?.provider), input.parentChangeRequest.number) })}</Text>
    </View> : null}
    {byPush() ? <ReviewPushFields testID={part("review")} preflight={input.changeIdPreflight ?? null} topic={topic()} onTopicChange={topic.set}
      hashtags={hashtags()} onHashtagsChange={hashtags.set} wip={form().draft} onWipChange={draftKind} privateChange={privateChange()}
      onPrivateChange={privateChange.set} onAddChangeId={input.host?.addChangeId ? addChangeId : undefined} disabled={creating()} /> : descriptionFields()}
    {needsPush() && !byPush() ? <View class={`flex-row items-center gap-1.5 ${MICRO} text-status-warning`}><Icon name="arrow-up" class="size-3.5" /><Text>{unpushed()}</Text></View> : null}
    {createTools()}{branchPush.dialogs}{confirm.dialog}
  </View>;
  const live = computed(() => liveChangeRequestOf(status(), identity()));
  const referenceOf = (request: ChangeRequest): RepositoryChangeRequestReference => {
    const live = pullReferenceFromChangeRequest(request);
    const listed = input.listedPull;
    return listed && listed.number === request.number && listed.provider === request.provider
      && listed.sourceRepo.owner === live.sourceRepo.owner && listed.sourceRepo.repo === live.sourceRepo.repo
      ? { ...live, labels: listed.labels, commentCount: listed.commentCount } : live;
  };
  const refreshPreviewReads = (reference: RepositoryChangeRequestReference, context: SourceControlReadContext) => async () => {
    const pull = { owner: reference.sourceRepo.owner, repo: reference.sourceRepo.repo, number: reference.number };
    await input.host?.refreshProviderReads?.(identity() ?? context, pull);
  };
  const preview = (shown: () => { request: ChangeRequest; context: SourceControlReadContext }) => {
    const request = () => shown().request;
    const reference = () => referenceOf(request());
    const patchset = () => {
      const revision = request().revisionNumber;
      return revision === undefined ? null : revision + 1;
    };
    return <View testID={input.testID} class="h-full min-h-0 flex-col">
      {byPush() && needsPush() ? <View class="shrink-0 flex-row items-center gap-2 border-b border-edge-muted px-4 py-2">
        <Icon name="arrow-up" class="size-3.5 text-status-warning" />
        <Text class={`min-w-0 flex-1 truncate ${MICRO}`}>{text("gitView.change.push.notUploaded")}</Text>
        <Hint label={text("contextTooltips.git.uploadPatchset")}>
          <Button size="sm" testID={part("upload-patchset")} disabled={creating()} onPress={() => void pushReview({ target: request().base }, true)}>
            <Icon name={creating() ? "loader-4" : "upload-2"} class={creating() ? "animate-spin" : ""} />
            <Text>{patchset() === null ? text("gitView.change.push.uploadNew") : text("gitView.change.push.uploadPatchset", { number: patchset() ?? 0 })}</Text>
          </Button>
        </Hint>
        {branchPush.dialogs}
      </View> : null}
      <View class="min-h-0 flex-1"><BranchPullRequestPreview refreshProviderReads={() => refreshPreviewReads(reference(), shown().context)()} {...input.preview}
        directory={directory} context={shown().context} changeRequest={request()} reference={reference()} onChanged={pinRefreshed()} statusStack={status()?.stack} /></View>
    </View>;
  };
  const shown = computed(() => {
    const request = live();
    const context = readContext();
    return request && context ? [{ request, context }] : [];
  });
  const loading = computed(() => {
    const request = pr();
    return Boolean((Boolean(request && !historical()) || (!request && !read().isInitialStatusResolved))
      && !statusError() && !disconnected() && (input.binding?.status === "loading" || readContext()));
  });
  const header = () => {
    const request = pr();
    return request ? requestHeader(request) : null;
  };
  const page = () => <View testID={input.testID} class="px-4 py-3">
    {header}
    <View testID={part("body")} class="gap-3 py-3">
      {notices()}
      {() => loading() ? <View testID={part("loading")} class={`flex-row items-center gap-2 ${MICRO}`}><Spinner /><Text>{text("gitView.pr.checkingStatus")}</Text></View> : untracked(creationForm)}
    </View>
  </View>;
  const unavailable = () => <View testID={input.testID} class="px-4 py-3">
    <View class="flex-row items-center justify-between gap-2 pt-1">
      <Text class={`min-w-0 ${META}`}>{text("gitView.pullRequest.availableOnFeatureBranches")}</Text>
      {input.repositoryHost ? <SourceControlAccountControl {...input.account} identity={input.repositoryHost} directory={directory} /> : null}
    </View>
  </View>;
  const mode = computed(() => !canShow() ? "unavailable" : shown().length > 0 ? "preview" : "page");
  const scrolled = (content: () => JSX.Element) => input.scrollerID
    ? <ScrollableOverlay frameTestID={input.scrollerID} outerClass="h-full" class="h-full" disableHorizontal useScrollShadow>{content()}</ScrollableOverlay>
    : content();
  const previews = () => <View class={`h-full min-h-0 ${input.scrollerID ? "pe-[6px]" : ""}`}>
    <Each of={shown()} key={({ request }) => request.number}>{(entry) => preview(entry)}</Each>
  </View>;
  return () => {
    switch (mode()) {
      case "unavailable": return untracked(() => scrolled(unavailable));
      case "preview": return untracked(previews);
      case "page": return untracked(() => scrolled(page));
    }
  };
}

export function PullRequestSection(props: PullRequestSectionProps) {
  const scope = computed(() => JSON.stringify([getRuntimeKey(), props.directory, props.branch]));
  return () => {
    const key = scope();
    return untracked(() => <ScopedPullRequest input={props} directory={props.directory} branch={props.branch} scope={key} />);
  };
}
