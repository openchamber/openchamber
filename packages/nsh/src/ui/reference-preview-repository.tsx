import { computed, effect, Image, signal, Text, View, type ViewRef } from "nsh";

import type { CachedValue } from "@/components/references/referenceCache";
import type { ReferenceCommentActions } from "@/components/references/ReferenceComments";
import { branchWriteAllowed, canEditReferenceText, canReplyToReference } from "@/components/references/referenceControls";
import { labelColor, REFERENCE_META_TEXT, referenceNumberLabel, repositoryStateLook } from "@/components/references/referencePickerItems";
import type { RepositoryReference, RepositoryReferenceDetail } from "@/lib/api/types";
import { joinProjectPath } from "@/lib/source-control/projectPath";
import type { SourceControlProviderDescriptor } from "@/lib/source-control/providers/descriptor";

import { openUrl } from "../host/open-url";
import { t, template } from "../lib/i18n";
import { Button } from "./button";
import { Checkbox } from "./checkbox";
import { CollapsedBody, ReferenceBody } from "./collapsed-body";
import { DropdownMenu } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { PreviewDisplayMenu } from "./preview-display-menu";
import { OptionalRefreshButton } from "./preview-refresh-button";
import { PullStackRows } from "./pull-stack-rows";
import { ReferenceBranchRow } from "./reference-branch-row";
import { ReferenceCommentsSection } from "./reference-comments-section";
import { CopyReferenceLinkButton, HostLink } from "./reference-link-buttons";
import { ReferenceMarkdownEditor } from "./reference-markdown-editor";
import { MetaRow, ReferenceAssigneesRow } from "./reference-meta-editors";
import { DiscussionCategory, ReferenceLabelChips } from "./reference-picker-row";
import {
  DEFAULT_DISPLAY,
  mapDetail,
  part,
  previewChecks,
  relativeLabel,
  sendsLabel,
  textDraftKey,
  type ReferencePreviewDisplay,
  type ReferencePreviewProps,
  type TextDraft,
} from "./reference-preview-model";
import { ChangeFlags, PreviewFrame, StatePill } from "./reference-preview-parts";
import { PullDetailRows } from "./reference-pull-details";
import { repositoryTimeline } from "./reference-timeline-entries";
import { referenceTitleKeys } from "./reference-title-keys";
import { toast } from "./toast";
import { rowTooltip } from "./row-tooltip";
import { TooltipView } from "./tooltip-hold";
import { Tooltip, TooltipPressable } from "./tooltip";

type RepositoryPreviewProps = Omit<ReferencePreviewProps, "item" | "trackerDetail" | "repositoryDetail" | "trackerStateControl" | "onOpenTrackerItem" | "commentActions"> & {
  reference: RepositoryReference;
  detail: CachedValue<RepositoryReferenceDetail>;
  descriptor: SourceControlProviderDescriptor;
  commentActions?: ReferenceCommentActions & { draftScope: string };
};

export function RepositoryPreview(props: RepositoryPreviewProps) {
  const localDisplay = signal(DEFAULT_DISPLAY);
  const display = () => props.display ?? localDisplay();
  const changeDisplay = (next: ReferencePreviewDisplay) => {
    localDisplay.set(next);
    props.onDisplayChange?.(next);
  };
  const brokenAvatar = signal<string | null>(null);
  const draftKey = () => textDraftKey(props.reference);
  const openEditor = signal<{ key: string; title: string; body: string } | null>(null);
  const savingKeys = signal<ReadonlySet<string>>(new Set());
  const savingSet = new Set<string>();
  const replyShownFor = signal<string | null>(null);
  let restoreEditFocus = false;

  const editing = () => {
    const open = openEditor();
    return open?.key === draftKey() ? open : null;
  };
  const saving = () => savingKeys().has(draftKey());
  const storedBody = () => (props.detail.status === "ready" ? props.detail.value.body : undefined) ?? props.reference.body;
  const canEditText = () => canEditReferenceText(props.reference, props.detail, props.descriptor.features, props.onSaveText !== undefined);
  const showEdit = computed(() => canEditText() && editing() === null);
  const trimmedTitle = () => editing()?.title.trim() ?? "";
  const changed = () => {
    const current = editing();
    return current !== null && (trimmedTitle() !== props.reference.title || current.body !== storedBody());
  };
  const canSave = () => changed() && trimmedTitle().length > 0 && !saving();

  const editDraft = (next: TextDraft) => {
    props.onTextDraftChange?.(props.reference, next);
    openEditor.set({ key: draftKey(), ...next });
  };
  const markSaving = (key: string, on: boolean) => {
    if (on) savingSet.add(key);
    else savingSet.delete(key);
    savingKeys.set(new Set(savingSet));
  };
  const closeEditor = (key: string) => {
    if (openEditor()?.key !== key) return;
    restoreEditFocus = key === draftKey();
    openEditor.set(null);
  };
  const editButtonRef = (node: ViewRef) => {
    if (!restoreEditFocus) return;
    restoreEditFocus = false;
    node.focus();
  };
  const cancelEditing = () => {
    const key = draftKey();
    if (savingSet.has(key)) return;
    props.onTextDraftChange?.(props.reference, null);
    closeEditor(key);
  };
  const saveText = async () => {
    const current = editing();
    const save = props.onSaveText;
    const updateDraft = props.onTextDraftChange;
    const reference = props.reference;
    const key = draftKey();
    if (!current || !canSave() || !save || savingSet.has(key)) return;
    const input = { title: trimmedTitle(), body: current.body };
    markSaving(key, true);
    try {
      await save(input);
      updateDraft?.(reference, null);
      closeEditor(key);
    } catch (error) {
      toast.error(t("sourceBoard.edit.saveFailed"), { description: error instanceof Error ? error.message : String(error) });
    } finally {
      markSaving(key, false);
    }
  };
  const openEditorFor = () => {
    const key = draftKey();
    openEditor.set({ key, ...(props.textDraft ?? { title: props.reference.title, body: storedBody() }) });
  };

  const titleKeys = referenceTitleKeys({ cancel: cancelEditing, save: () => void saveText() });

  effect(() => {
    const allowed = canReplyToReference(props.reference, props.detail);
    const url = props.reference.url;
    const shown = replyShownFor();
    if (allowed && shown !== url) replyShownFor.set(url);
    if (!allowed && shown !== null && (shown !== url || props.detail.status !== "loading")) replyShownFor.set(null);
  });
  const canReply = computed(() =>
    canReplyToReference(props.reference, props.detail) || (props.detail.status === "loading" && replyShownFor() === props.reference.url));

  const readDetail = computed(() => props.detail);
  const comments = computed(() => mapDetail(readDetail(), repositoryTimeline));

  const look = () => repositoryStateLook(props.reference, props.pullStatus.status === "ready" ? props.pullStatus.value : null);
  const labels = () => props.reference.labels.map((label) => ({ name: label.name, color: labelColor(label.color) }));
  const assignees = () => (props.reference.kind === "issue" && props.detail.status === "ready" ? props.detail.value.assignees : undefined);
  const showsAssignees = computed(() =>
    props.reference.kind === "issue" &&
    (props.detail.status === "ready"
      ? assignees() !== undefined && (Boolean(props.assigneesControl) || (assignees()?.length ?? 0) > 0)
      : props.detail.status !== "error" && Boolean(props.assigneesControl)));
  const updated = () => relativeLabel(props.reference.updatedAt, props.now);
  const body = () => (props.reference.body.trim() ? props.reference.body : "");
  const stack = () => (props.reference.kind === "pull" && props.detail.status === "ready" ? props.detail.value.pull?.stack ?? null : null);
  const numberLabel = (number: number) => referenceNumberLabel({ ...props.reference, number }, props.descriptor);
  const stackPosition = () => {
    const current = stack();
    return current ? current.layers.findIndex((layer) => layer.number === props.reference.number) + 1 : 0;
  };

  const footer = () =>
    props.footer ?? (
      <View class="flex-col gap-2">
        <Text testID={part(props.testID, "sends")} class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{sendsLabel(props.reference.kind, props.purpose)}</Text>
        {props.reference.kind === "pull" ? (
          <View class="flex-row items-center gap-2">
            <Checkbox
              testID={part(props.testID, "include-diff")}
              checked={props.includeDiff}
              onChange={props.onIncludeDiffChange}
              ariaLabel={t("references.picker.preview.includeDiff")}
            />
            <View class="cursor-pointer" focusable={false} onPress={() => props.onIncludeDiffChange(!props.includeDiff)}>
              <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground">{t("references.picker.preview.includeDiff")}</Text>
            </View>
          </View>
        ) : null}
      </View>
    );

  const header = (
    <>
      <View class="flex-row items-center gap-2">
        {props.stateMenu ? (
          <DropdownMenu
            align="start"
            contentClass="w-56"
            trigger={
              <TooltipView
                tooltip={rowTooltip(<Text>{t("contextTooltips.tracker.changeState")}</Text>, { side: "bottom" })}
                testID={part(props.testID, "state-menu")}
                role="button"
                accessibilityLabel={t("references.picker.preview.stateMenuAria", { state: template(look().labelKey) })}
                class="max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:justify-center shrink-0 rounded-full pb-px transition-opacity hover:opacity-85 focus-visible:ring-2 focus-visible:ring-ring"
              >
                <StatePill
                  icon={look().icon}
                  color={look().color}
                  label={template(look().labelKey)}
                  trailing={<Icon name="arrow-down-s" class="size-3.5 opacity-70" />}
                />
              </TooltipView>
            }
          >
            {props.stateMenu}
          </DropdownMenu>
        ) : (
          <StatePill testID={part(props.testID, "state")} icon={look().icon} color={look().color} label={template(look().labelKey)} />
        )}
        <Text testID={part(props.testID, "number")} class={`min-w-0 shrink truncate text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] ${REFERENCE_META_TEXT}`}>
          {`${joinProjectPath(props.reference.sourceRepo.owner, props.reference.sourceRepo.repo)} ${referenceNumberLabel(props.reference, props.descriptor)}`}
        </Text>
        {showEdit() ? (
          <Tooltip side="bottom" content={<Text>{t("sourceBoard.edit.action")}</Text>} triggerClass="ms-auto shrink-0">
            <TooltipPressable
              testID={part(props.testID, "edit")}
              ref={editButtonRef}
              role="button"
              accessibilityLabel={t("sourceBoard.edit.action")}
              onPress={openEditorFor}
              class={`size-6 max-[1025px]:pointer-coarse:size-9 shrink-0 items-center justify-center rounded-md hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring ${REFERENCE_META_TEXT}`}
            >
              <Icon name="pencil" class="size-3.5" />
            </TooltipPressable>
          </Tooltip>
        ) : null}
        <OptionalRefreshButton testID={part(props.testID, "refresh")} onRefresh={props.onRefresh} className={showEdit() ? undefined : "ms-auto"} />
        <CopyReferenceLinkButton testID={part(props.testID, "copy-link")} url={props.reference.url} class={props.onRefresh || showEdit() ? undefined : "ms-auto"} />
        <HostLink testID={part(props.testID, "host-link")} url={props.reference.url} label={props.descriptor.label} />
        <PreviewDisplayMenu referencePreviewNewestFirst={display().newestFirst} referencePreviewCollapseDescription={display().collapseDescription}
          onDisplayChange={(changes) => changeDisplay({
            newestFirst: changes.referencePreviewNewestFirst ?? display().newestFirst,
            collapseDescription: changes.referencePreviewCollapseDescription ?? display().collapseDescription,
          })} testID={part(props.testID, "display")} />
      </View>
      {editing() !== null ? (
        <View testID={part(props.testID, "title-editor")} class="min-w-0 flex-1 flex-row items-center gap-2">
          <Input
            testID={part(props.testID, "title-input")}
            size="compact"
            autoFocus
            class="min-w-0 flex-1"
            value={editing()?.title ?? ""}
            onChange={(value) => {
              const current = editing();
              if (current) editDraft({ title: value, body: current.body });
            }}
            {...titleKeys}
            label={t("sourceBoard.edit.title")}
            placeholder={t("sourceBoard.edit.title")}
            disabled={saving()}
          />
          <Button testID={part(props.testID, "save")} size="sm" onPress={() => void saveText()} disabled={!canSave()}>
            {saving() ? <Icon name="loader-4" class="size-3.5 animate-spin" /> : null}
            <Text>{t("sourceBoard.edit.save")}</Text>
          </Button>
          <Button testID={part(props.testID, "cancel")} size="sm" variant="ghost" onPress={cancelEditing} disabled={saving()} label={t("sourceBoard.edit.cancel")} />
        </View>
      ) : (
        <Text testID={part(props.testID, "title")} class="text-[14px] leading-5 max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-semibold text-foreground">
          {props.reference.title}
        </Text>
      )}
      <ChangeFlags reference={props.reference} testID={part(props.testID, "flags")} />
    </>
  );

  const branchReferences = computed(() => {
    const reference = props.reference;
    return reference.kind === "pull" ? [reference] : [];
  });
  const pullRows = <Each of={branchReferences()} key={(reference) => reference.url}>{(reference) => (
    <>
      <ReferenceBranchRow
        reference={reference()}
        branchHeads={props.descriptor.features.branchHeads}
        descriptor={props.descriptor}
        directory={props.directory}
        readContext={props.baseChange?.readContext}
        baseWrites={props.baseChange?.baseWrites}
        branchWriteAccess={branchWriteAllowed(props.detail)}
        onChanged={props.onRefresh}
      />
      <PullDetailRows
        testID={props.testID}
        detail={props.detail}
        reference={reference()}
        checks={previewChecks(reference(), props.pullStatus, props.detail)}
        links={props.pullLinks}
        onOpenChecks={props.onOpenChecks}
        reviewersControl={props.reviewersControl}
        reviewActions={props.threadActions?.reviews}
        reviewWrites={props.reviewWrites}
        revisionChoice={props.descriptor.features.revisions ? props.revisionChoice : undefined}
      />
    </>
  )}</Each>;
  const meta = (
    <View class="grid items-center gap-x-4 gap-y-1.5" style={{ gridTemplateColumns: "max-content minmax(0, 1fr)" }}>
      {props.reference.author ? (
        <MetaRow label={t("references.picker.preview.author")}>
          <View testID={part(props.testID, "author")} class="flex-row items-center gap-1.5">
            {props.reference.author.avatarUrl && props.reference.author.avatarUrl !== brokenAvatar() ? (
              <Image src={props.reference.author.avatarUrl} class="size-4 rounded-full" onError={() => brokenAvatar.set(props.reference.author?.avatarUrl ?? null)} />
            ) : props.reference.author.avatarUrl ? (
              <View class="size-4 items-center justify-center rounded-full bg-surface-muted">
                <Text class="text-[10px] leading-[10px]">{props.reference.author.login.slice(0, 1).toUpperCase()}</Text>
              </View>
            ) : null}
            <Text>{props.reference.author.login}</Text>
          </View>
        </MetaRow>
      ) : null}
      {updated() ? (
        <MetaRow label={t("references.picker.preview.updated")}>
          <Text>{updated()}</Text>
        </MetaRow>
      ) : null}
      {props.reference.kind === "discussion" ? (
        <>
          <MetaRow label={t("references.picker.preview.category")}>
            <DiscussionCategory category={props.reference.category} />
          </MetaRow>
          {props.reference.category.answerable ? (
            <MetaRow label={t("references.picker.preview.answer")}>
              {props.reference.answered ? (
                <View class="flex-row items-center gap-1">
                  <Icon name="checkbox-circle" class="size-3.5 text-status-success" />
                  <Text>{t("references.picker.state.answered")}</Text>
                </View>
              ) : (
                <Text>{t("references.picker.discussion.unanswered")}</Text>
              )}
            </MetaRow>
          ) : null}
          {props.reference.upvotes > 0 ? (
            <MetaRow label={t("references.picker.preview.upvotes")}>
              <Text class="tabular-nums">{String(props.reference.upvotes)}</Text>
            </MetaRow>
          ) : null}
          {props.reference.locked ? (
            <MetaRow label={t("references.picker.preview.locked")}>
              <Text>{t("references.picker.discussion.lockedNote")}</Text>
            </MetaRow>
          ) : null}
        </>
      ) : null}
      {pullRows}
      {showsAssignees() ? <ReferenceAssigneesRow control={props.assigneesControl} assignees={assignees() ?? []} /> : null}
      {props.labelsControl ? (
        <MetaRow label={t("references.picker.preview.labels")}>{props.labelsControl}</MetaRow>
      ) : labels().length > 0 ? (
        <MetaRow label={t("references.picker.preview.labels")}>
          <ReferenceLabelChips labels={labels()} />
        </MetaRow>
      ) : null}
    </View>
  );

  const stackSection = () => {
    const shownStack = stack();
    if (!shownStack) return null;
    return (
        <View testID={part(props.testID, "stack")} class="flex-col gap-2 border-b border-edge pb-4">
          <View class="flex-row items-center gap-2">
            <Text class="text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-semibold text-foreground">{t("stacks.preview.label")}</Text>
            {stackPosition() > 0 ? (
              <Text class={`text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] tabular-nums ${REFERENCE_META_TEXT}`}>
                {t("stacks.preview.position", { position: stackPosition(), size: shownStack.layers.length ?? 0 })}
              </Text>
            ) : null}
            {shownStack.number !== null && (shownStack.layers.filter((layer) => layer.state === "open").length ?? 0) > 1 ? (
              <View role="link" onPress={() => void openUrl(props.reference.url)} class={`ms-auto flex-row items-center gap-1 ${REFERENCE_META_TEXT}`}>
                <Text class={`text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] ${REFERENCE_META_TEXT}`}>{t("stacks.preview.rebaseOnHost")}</Text>
                <Icon name="external-link" class="size-3.5" />
              </View>
            ) : null}
          </View>
          <PullStackRows stack={shownStack} current={props.reference.number} numberLabel={numberLabel} currentLook={look()} onOpen={props.onOpenStackLayer} />
        </View>
    );
  };

  return (
    <PreviewFrame testID={props.testID} pinned={props.pinned} footer={footer()} header={header} meta={meta}>
      <>
        {stackSection()}

        <View testID={part(props.testID, "body")} class="min-w-0 flex-1">
          {editing() !== null ? (
            <>
              <ReferenceMarkdownEditor
                testID={part(props.testID, "body-editor")}
                value={editing()?.body ?? ""}
                onChange={(text: string) => {
                  const current = editing();
                  if (current) editDraft({ title: current.title, body: text });
                }}
                onSubmit={() => void saveText()}
                onCancel={cancelEditing}
                placeholder={t("sourceBoard.edit.body")}
                disabled={saving()}
                aria-label={t("sourceBoard.edit.body")}
              />
            </>
          ) : body() ? (
            <CollapsedBody collapsed={display().collapseDescription}>
              <ReferenceBody content={body()} rewrite={props.rewriteMarkdown} repositoryLinks={props.referenceLinks?.repository ?? null} directory={props.referenceLinks?.directory ?? null} />
            </CollapsedBody>
          ) : (
            <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{t("references.picker.preview.noDescription")}</Text>
          )}
          {props.reference.bodyTruncated ? (
            <Text class="mt-3 text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{t("references.picker.preview.truncated")}</Text>
          ) : null}
        </View>

        <ReferenceCommentsSection
          state={comments()}
          total={props.detail.status === "ready" ? props.detail.value.commentTotal : null}
          activity={props.reference.kind === "pull"}
          now={props.now}
          attachments={props.commentAttachments}
          threadActions={props.threadActions}
          commentActions={props.commentActions}
          newestFirst={display().newestFirst}
          threadsUnavailable={props.detail.status === "ready" && props.detail.value.threadsUnavailable === true}
        />
        {canReply() ? props.reply : null}
      </>
    </PreviewFrame>
  );
}
