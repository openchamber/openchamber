import { computed, effect, signal, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";

import type { CachedValue } from "@/components/references/referenceCache";
import { labelColor, referenceNumberLabel } from "@/components/references/referencePickerItems";
import type { ChangeRequestWrite } from "@/components/sourceBoard/changeRequestWrites";
import type {
  Label,
  RepositoryChangeRequestReference,
  RepositoryIssueReference,
  RepositoryReference,
  RepositoryReferenceDetail,
  RepositoryReferenceReviewer,
  SourceControlAPI,
  SourceControlReadContext,
} from "@/lib/api/types";
import { unknownProviderDescriptor, type SourceControlProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import { t } from "../lib/i18n";
import { getRuntimeKey } from "../state/runtime-switch";
import { Icon } from "./icon";
import { ReferenceLabelChips } from "./reference-picker-row";
import { ReviewerPerson } from "./reviewer-chip";
import { SourceBoardChoicePicker, type BoardChoice } from "./source-board-choice-picker";
import { toast } from "./toast";

export type SourceBoardSourceControl = Pick<
  SourceControlAPI,
  | "changeRequestSetLabels"
  | "discussionSetLabels"
  | "issueSetLabels"
  | "referenceLabels"
  | "changeRequestSetReviewers"
  | "referenceReviewers"
  | "changeRequestSetBase"
  | "projectBranches"
  | "issueSetAssignees"
>;

type Lifted = {
  sourceControl?: SourceBoardSourceControl;
  descriptor?: SourceControlProviderDescriptor;
  newMutationKey?: () => string;
  testID?: string;
};

const SPINNER_CLASS = "size-3.5 animate-spin text-muted-foreground";

const defaultMutationKey = (): string => crypto.randomUUID();

const descriptorFor = (props: Lifted, provider: string): SourceControlProviderDescriptor =>
  props.descriptor ?? unknownProviderDescriptor(provider);

const labelChoice = (label: Label): BoardChoice => ({
  id: label.name,
  label: label.name,
  content: <ReferenceLabelChips labels={[{ name: label.name, color: labelColor(label.color) }]} />,
});

const reviewerChoice = (person: RepositoryReferenceReviewer): BoardChoice => ({
  id: person.id,
  label: person.login,
  content: <ReviewerPerson person={person} />,
});

function MetaValue(props: { empty: boolean; children: JSX.Element; picker: JSX.Element | null; testID?: string }) {
  return (
    <View testID={props.testID} class="flex min-w-0 flex-row flex-wrap items-center gap-x-2 gap-y-1">
      {props.empty
        ? <Text testID={props.testID ? `${props.testID}-none` : undefined} class="text-muted-foreground">{t("sourceBoard.meta.none")}</Text>
        : props.children}
      {props.picker}
    </View>
  );
}

export type SourceBoardLabelsProps = Lifted & {
  reference: RepositoryReference;
  context: SourceControlReadContext;
  onWritten?: (reference: RepositoryReference, labels: Label[]) => void;
  onChanged: () => void;
};

export function SourceBoardLabels(props: SourceBoardLabelsProps) {
  const busy = signal(false);
  let repositoryLabels: Label[] = [];
  const project = () => ({ owner: props.reference.sourceRepo.owner, repo: props.reference.sourceRepo.repo });

  const commit = async (labels: string[]) => {
    const { reference, sourceControl, onWritten, onChanged } = props;
    busy.set(true);
    const shown = reference.labels.map((label) => label.name);
    try {
      if (sourceControl) {
        const payload = {
          ...props.context,
          idempotencyKey: (props.newMutationKey ?? defaultMutationKey)(),
          target: { project: { owner: project().owner, name: project().repo }, number: reference.number },
          labels,
          add: labels.filter((name) => !shown.includes(name)),
          remove: shown.filter((name) => !labels.includes(name)),
        };
        if (reference.kind === "pull") await sourceControl.changeRequestSetLabels(payload);
        else if (reference.kind === "discussion") await sourceControl.discussionSetLabels(payload);
        else await sourceControl.issueSetLabels(payload);
      }
      onWritten?.(reference, labels.map((name) => (
        reference.labels.find((label) => label.name === name)
          ?? repositoryLabels.find((label) => label.name === name)
          ?? { name }
      )));
    } catch (error) {
      toast.error(t("sourceBoard.toast.labelsFailed", { reference: referenceNumberLabel(reference, descriptorFor(props, reference.provider)) }), {
        description: error instanceof Error ? error.message : String(error),
      });
    } finally {
      busy.set(false);
      onChanged();
    }
  };

  return (
    <MetaValue
      testID={props.testID}
      empty={props.reference.labels.length === 0}
      picker={(
        <SourceBoardChoicePicker
          testID={props.testID ? `${props.testID}-picker` : undefined}
          ariaLabel={t("sourceBoard.labels.edit")}
          searchPlaceholder={t("sourceBoard.labels.search")}
          emptyText={t("sourceBoard.labels.empty")}
          selected={props.reference.labels.map((label) => label.name)}
          selectedChoices={props.reference.labels.map(labelChoice)}
          loadChoices={async () => {
            repositoryLabels = props.sourceControl ? await props.sourceControl.referenceLabels(props.context, project()) : [];
            return repositoryLabels.map(labelChoice);
          }}
          onCommit={(labels: string[]) => void commit(labels)}
          busy={busy()}
        />
      )}
    >
      <ReferenceLabelChips
        testID={props.testID ? `${props.testID}-chips` : undefined}
        labels={props.reference.labels.map((label) => ({ name: label.name, color: labelColor(label.color) }))}
      />
    </MetaValue>
  );
}

export type SourceBoardReviewerPickerProps = Lifted & {
  pull: RepositoryChangeRequestReference;
  detail: CachedValue<RepositoryReferenceDetail>;
  context: SourceControlReadContext;
  onChanged: () => void;
};

export function SourceBoardReviewerPicker(props: SourceBoardReviewerPickerProps) {
  const busy = signal(false);
  const reviewers = () => (props.detail.status === "ready" ? props.detail.value.pull?.reviewers ?? [] : null);
  const project = () => ({ owner: props.pull.sourceRepo.owner, repo: props.pull.sourceRepo.repo });

  const commit = async (ids: string[]) => {
    const { pull, onChanged } = props;
    busy.set(true);
    try {
      await props.sourceControl?.changeRequestSetReviewers({
        ...props.context,
        idempotencyKey: (props.newMutationKey ?? defaultMutationKey)(),
        target: { project: { owner: project().owner, name: project().repo }, number: pull.number },
        reviewers: ids,
      });
    } catch (error) {
      toast.error(t("sourceBoard.toast.reviewersFailed", { reference: referenceNumberLabel(pull, descriptorFor(props, pull.provider)) }), {
        description: error instanceof Error ? error.message : String(error),
      });
    } finally {
      busy.set(false);
      onChanged();
    }
  };

  const shown = computed(() => {
    if (props.detail.status === "error") return "nothing";
    if (!reviewers()) return "loading";
    return props.pull.state === "open" ? "picker" : "nothing";
  });
  const people = () => reviewers() ?? [];

  return () => {
    if (shown() === "loading") return <Icon testID={props.testID ? `${props.testID}-loading` : undefined} name="loader-4" class={SPINNER_CLASS} />;
    if (shown() === "nothing") return null;
    return (
      <SourceBoardChoicePicker
        testID={props.testID}
        ariaLabel={t("sourceBoard.reviewers.edit")}
        searchPlaceholder={t("sourceBoard.reviewers.search")}
        emptyText={t("sourceBoard.reviewers.empty")}
        selected={people().map((person) => person.id)}
        selectedChoices={people().map(reviewerChoice)}
        loadChoices={async () => {
          const pull = props.pull;
          const descriptor = descriptorFor(props, pull.provider);
          const listed = props.sourceControl ? await props.sourceControl.referenceReviewers(props.context, project()) : [];
          return listed
            .filter((person) => descriptor.features.authorCanReview || person.login !== pull.author?.login)
            .map(reviewerChoice);
        }}
        onCommit={(ids: string[]) => void commit(ids)}
        busy={busy()}
      />
    );
  };
}

export type SourceBoardBaseProps = Lifted & {
  pull: RepositoryChangeRequestReference;
  context: SourceControlReadContext;
  onChanged: () => void | Promise<void>;
  sheet?: boolean;
  write?: ChangeRequestWrite | null;
  claimWrite?: (pull: RepositoryChangeRequestReference, kind: ChangeRequestWrite) => boolean;
  releaseWrite?: (pull: RepositoryChangeRequestReference) => void;
};

export function SourceBoardBase(props: SourceBoardBaseProps) {
  const localWrite = signal<ChangeRequestWrite | null>(null);
  const write = () => (props.write !== undefined ? props.write : localWrite());
  const claim = (pull: RepositoryChangeRequestReference): boolean => {
    if (props.claimWrite) return props.claimWrite(pull, "base");
    if (write() !== null) return false;
    localWrite.set("base");
    return true;
  };
  const release = (pull: RepositoryChangeRequestReference) => {
    if (props.releaseWrite) props.releaseWrite(pull);
    else localWrite.set(null);
  };
  let shown = { head: props.pull.head, base: props.pull.base };

  const commit = async (base: string) => {
    const { pull, onChanged } = props;
    if (!claim(pull)) return;
    try {
      await props.sourceControl?.changeRequestSetBase({
        ...props.context,
        idempotencyKey: (props.newMutationKey ?? defaultMutationKey)(),
        target: { project: { owner: pull.sourceRepo.owner, name: pull.sourceRepo.repo }, number: pull.number, ...shown },
        base,
      });
      await onChanged();
    } catch (error) {
      toast.error(t("sourceBoard.base.failed", { reference: referenceNumberLabel(pull, descriptorFor(props, pull.provider)) }), {
        description: error instanceof Error ? error.message : String(error),
      });
    } finally {
      release(pull);
    }
  };

  return (
    <SourceBoardChoicePicker
      testID={props.testID}
      single
      ariaLabel={t("sourceBoard.base.edit")}
      searchPlaceholder={t("sourceBoard.base.search")}
      emptyText={t("sourceBoard.base.empty")}
      selected={[]}
      loadChoices={async () => {
        const pull = props.pull;
        shown = { head: pull.head, base: pull.base };
        const branches = props.sourceControl
          ? await props.sourceControl.projectBranches(props.context, pull.sourceRepo.owner, pull.sourceRepo.repo)
          : [];
        return branches
          .filter((branch) => branch !== pull.base)
          .map((branch) => ({
            id: branch,
            label: branch,
            content: (
              <View class="flex min-w-0 flex-1 flex-row items-center gap-2">
                <Icon name="git-branch" class="size-3.5 shrink-0 text-muted-foreground" />
                <Text class="truncate font-mono">{branch}</Text>
              </View>
            ),
          }));
      }}
      onCommit={([base]: string[]) => void commit(base)}
      busy={write() === "base"}
      disabled={write() !== null}
      sheet={props.sheet ?? false}
    />
  );
}

export type SourceBoardAssigneesProps = Lifted & {
  issue: RepositoryIssueReference;
  detail: CachedValue<RepositoryReferenceDetail>;
  writeAccess?: boolean;
  context: SourceControlReadContext;
  onChanged: () => void | Promise<void>;
  sheet?: boolean;
  assigneeCandidates?: RepositoryReferenceReviewer[] | null;
  onAssigneeCandidates?: (people: RepositoryReferenceReviewer[]) => void;
};

export function SourceBoardAssignees(props: SourceBoardAssigneesProps) {
  const busy = signal(false);
  const assignees = () => (props.detail.status === "ready" ? props.detail.value.assignees ?? null : null);
  const canEdit = () => descriptorFor(props, props.issue.provider).features.issueAssignees && props.writeAccess !== false;
  const candidateKey = computed(() => {
    if (!props.sourceControl || !canEdit() || props.assigneeCandidates !== undefined) return null;
    const context = props.context;
    const { owner, repo } = props.issue.sourceRepo;
    return JSON.stringify([
      getRuntimeKey(), context.provider, context.instance, context.accountId, context.directory,
      context.repositoryId, context.primaryRemote, context.bindingRevision, context.linked, owner, repo,
    ]);
  });
  const supportedKey = signal<string | null>(null);

  effect(() => {
    const key = candidateKey();
    supportedKey.set(null);
    if (!key) return;
    const { sourceControl, context, issue } = untracked(() => ({
      sourceControl: props.sourceControl, context: props.context, issue: props.issue,
    }));
    if (!sourceControl) return;
    const { owner, repo } = issue.sourceRepo;
    let active = true;
    void untracked(() => sourceControl.referenceReviewers(context, { owner, repo }, "assignee")).then(
      () => { if (active) supportedKey.set(key); },
      (error: unknown) => {
        const unsupported = error instanceof Error && "code" in error && error.code === "SOURCE_CONTROL_CAPABILITY_UNSUPPORTED";
        if (active) supportedKey.set(unsupported ? null : key);
      },
    );
    return () => { active = false; };
  });

  const commit = async (ids: string[]) => {
    const { issue, onChanged } = props;
    busy.set(true);
    try {
      await props.sourceControl?.issueSetAssignees({
        ...props.context,
        idempotencyKey: (props.newMutationKey ?? defaultMutationKey)(),
        target: { project: { owner: issue.sourceRepo.owner, name: issue.sourceRepo.repo }, number: issue.number },
        assignees: ids,
      });
    } catch (error) {
      toast.error(t("sourceBoard.assignees.saveFailed", { reference: referenceNumberLabel(issue, descriptorFor(props, issue.provider)) }), {
        description: error instanceof Error ? error.message : String(error),
      });
    } finally {
      try {
        await onChanged();
      } finally {
        busy.set(false);
      }
    }
  };

  const loading = computed(() => props.detail.status === "idle" || props.detail.status === "loading");
  const listed = computed(() => assignees() !== null);
  const people = () => assignees() ?? [];
  const editable = computed(() => {
    if (!canEdit()) return false;
    if (props.assigneeCandidates !== undefined) return props.assigneeCandidates !== null;
    const key = candidateKey();
    return key !== null && supportedKey() === key;
  });

  return () => {
    if (loading()) {
      return <Icon testID={props.testID ? `${props.testID}-loading` : undefined} name="loader-4" class={SPINNER_CLASS} />;
    }
    if (!listed()) return null;
    return (
      <MetaValue
        testID={props.testID}
        empty={false}
        picker={editable() ? (
          <SourceBoardChoicePicker
            testID={props.testID ? `${props.testID}-picker` : undefined}
            ariaLabel={t("sourceBoard.assignees.edit")}
            searchPlaceholder={t("sourceBoard.reviewers.search")}
            emptyText={t("sourceBoard.reviewers.empty")}
            selected={people().map((person) => person.id)}
            selectedChoices={people().map(reviewerChoice)}
            loadChoices={async () => {
              const { owner, repo } = props.issue.sourceRepo;
              const { onAssigneeCandidates } = props;
              const listed = props.sourceControl ? await props.sourceControl.referenceReviewers(props.context, { owner, repo }, "assignee") : [];
              onAssigneeCandidates?.(listed);
              return listed.map(reviewerChoice);
            }}
            onCommit={(ids: string[]) => void commit(ids)}
            busy={busy()}
            sheet={props.sheet ?? false}
          />
        ) : null}
      >
        {people().length === 0
          ? <Text testID={props.testID ? `${props.testID}-empty` : undefined} class="text-muted-foreground">{t("sourceBoard.assignees.empty")}</Text>
          : (
            <>
              {people().map((person) => (
                <View testID={props.testID ? `${props.testID}-person-${person.login}` : undefined}>
                  <ReviewerPerson person={person} />
                </View>
              ))}
            </>
          )}
      </MetaValue>
    );
  };
}
