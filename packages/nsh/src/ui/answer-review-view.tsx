import { Scroll, signal, Text, View } from "nsh";

import type { AnswerProblem, AnswerReview, ReviewField, ReviewRow } from "@/components/chat/sharePages/received/answerReview";
import { MAX_ANSWER_DATA_LENGTH, MAX_ANSWER_SUMMARY_LENGTH } from "@/lib/received-pages/answerLimits";

import { t } from "../lib/i18n";
import { Icon } from "./icon";

export type AnswerReviewViewProps = {
  review: AnswerReview;
  technicalDetailsOpen?: boolean;
  onTechnicalDetailsOpenChange?: (open: boolean) => void;
  testID?: string;
};

const PROSE = "whitespace-pre-wrap break-words text-foreground";
const MONO = "font-mono text-xs leading-4";
const ROW = "min-w-0 flex-col gap-0.5";
const proseDirection = { writingDirection: "auto", textAlign: "start" } as const;
const codeDirection = { writingDirection: "ltr", textAlign: "left" } as const;

function partID(base: string | undefined, part: string) {
  return base === undefined ? undefined : `${base}-${part}`;
}

function problemText(problem: AnswerProblem) {
  switch (problem) {
    case "empty-summary":
      return t("chat.sharedPage.draft.problem.emptySummary");
    case "summary-too-long":
      return t("chat.sharedPage.draft.problem.summaryTooLong", { limit: MAX_ANSWER_SUMMARY_LENGTH });
    case "data-too-large":
      return t("chat.sharedPage.draft.problem.dataTooLarge", { limit: MAX_ANSWER_DATA_LENGTH });
  }
}

function Prose(props: { text: string; testID?: string }) {
  return (
    <View testID={props.testID}>
      {props.text ? <Text style={proseDirection} class={PROSE}>{props.text}</Text> : null}
    </View>
  );
}

function FormRows(props: { rows: ReviewRow[]; note: string | null; testID?: string }) {
  const noteLabel = () => t("chat.uiBlock.note.label");
  return (
    <View testID={props.testID} class="gap-1.5">
      {props.rows.map((row, index) => {
        const id = partID(props.testID, `row-${index}`);
        return (
          <View testID={id} class={ROW}>
            {row.label !== "" ? (
              <Text testID={partID(id, "label")} class="text-muted-foreground" style={proseDirection}>
                {row.label ?? t("chat.sharedPage.draft.action")}
              </Text>
            ) : null}
            {row.value ? <Prose testID={partID(id, "value")} text={row.value} /> : null}
            {row.note ? <Prose testID={partID(id, "note")} text={`${noteLabel()}: ${row.note}`} /> : null}
          </View>
        );
      })}
      {props.note ? (
        <View testID={partID(props.testID, "note")} class={ROW}>
          <Text testID={partID(props.testID, "note-label")} class="text-muted-foreground">{noteLabel()}</Text>
          <Prose testID={partID(props.testID, "note-value")} text={props.note} />
        </View>
      ) : null}
    </View>
  );
}

function PlanComments(props: { comments: Extract<AnswerReview, { kind: "plan" }>["comments"]; testID?: string }) {
  return (
    <View testID={props.testID} role="list" class="gap-1.5">
      {props.comments.map((comment, index) => {
        const id = partID(props.testID, `step-${index}`);
        return (
          <View testID={id} class={ROW}>
            <View class="min-w-0 flex-row gap-1.5 text-muted-foreground">
              <Text testID={partID(id, "number")} class="shrink-0 tabular-nums">{`${comment.number}.`}</Text>
              <Text testID={partID(id, "title")} class="min-w-0 shrink" style={proseDirection}>{comment.title}</Text>
            </View>
            <View testID={partID(id, "comment")} class="ps-4">
              <Text style={proseDirection} class={PROSE}>{comment.text}</Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

function FieldValue(props: { field: ReviewField; testID?: string }) {
  return () => {
    const { type, value } = props.field;
    if (type === "json") {
      return (
        <Scroll
          testID={props.testID}
          class="w-full max-h-40 shrink-0 rounded-md bg-syntax-background"
          style={{ direction: "ltr" }}
          zoomable={false}
        >
          <Scroll horizontal zoomable={false} contentClass="p-2">
            <Text class={`${MONO} whitespace-pre select-text text-foreground`} style={codeDirection}>{value}</Text>
          </Scroll>
        </Scroll>
      );
    }
    if (type === "scalar") {
      return (
        <View testID={props.testID} class="min-h-5 justify-center">
          <Text class={`${MONO} self-start whitespace-nowrap text-foreground`} style={codeDirection}>{value}</Text>
        </View>
      );
    }
    return (
      <View testID={props.testID} class="items-start">
        <Text class={PROSE} style={{ writingDirection: "auto" }}>{`"${value}"`}</Text>
      </View>
    );
  };
}

function TechnicalDetails(props: AnswerReviewViewProps) {
  const ownOpen = signal(false);
  const open = () => props.technicalDetailsOpen ?? ownOpen();
  const label = () => t("chat.sharedPage.draft.technical");
  const id = () => partID(props.testID, "technical");

  function toggle() {
    const next = !open();
    if (props.technicalDetailsOpen === undefined) ownOpen.set(next);
    props.onTechnicalDetailsOpenChange?.(next);
  }

  return (
    <View testID={id()} class="min-w-0">
      <View
        testID={partID(id(), "trigger")}
        role="button"
        accessibilityLabel={label()}
        accessibilityState={{ expanded: open() }}
        onPress={toggle}
        class="self-start flex-row items-center gap-1 cursor-pointer text-muted-foreground hover:text-foreground focus-visible:bg-interactive-hover"
      >
        <Text>{label()}</Text>
        <View accessibilityElementsHidden>
          <Icon name="arrow-down-s" class={`size-3.5 transition-transform ${open() ? "rotate-180" : ""}`} />
        </View>
      </View>
      {open() ? (
        <View testID={partID(id(), "body")} class="mt-1.5 gap-1.5">
          <View testID={partID(id(), "summary")} class={ROW}>
            <Text testID={partID(id(), "summary-label")} class="text-muted-foreground">{t("chat.sharedPage.draft.summary")}</Text>
            <Prose testID={partID(id(), "summary-value")} text={props.review.summary} />
          </View>
          {props.review.fields.map((field, index) => {
            const fieldID = partID(id(), `field-${index}`);
            return (
              <View testID={fieldID} class={ROW}>
                {field.key ? (
                  <Text testID={partID(fieldID, "key")} class={`${MONO} text-muted-foreground`} style={codeDirection}>{field.key}</Text>
                ) : null}
                <FieldValue testID={partID(fieldID, "value")} field={field} />
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

export function AnswerReviewView(props: AnswerReviewViewProps) {
  const content = () => {
    const { review, testID } = props;
    if (review.kind === "plan") {
      return review.comments.length
        ? <PlanComments testID={partID(testID, "content")} comments={review.comments} />
        : <Prose testID={partID(testID, "content")} text={t("shareDocument.plan.looksGood")} />;
    }
    if (review.kind === "form" && (review.rows.length || review.note)) {
      return <FormRows testID={partID(testID, "content")} rows={review.rows} note={review.note} />;
    }
    return <Prose testID={partID(testID, "content")} text={review.kind === "message" ? review.reply : review.summary} />;
  };

  return (
    <View testID={props.testID} class="gap-2">
      {props.review.problem ? (
        <Text testID={partID(props.testID, "problem")} role="alert" accessibilityLiveRegion="assertive" class="text-status-error">
          {problemText(props.review.problem)}
        </Text>
      ) : null}
      {content()}
      <TechnicalDetails
        review={props.review}
        testID={props.testID}
        technicalDetailsOpen={props.technicalDetailsOpen}
        onTechnicalDetailsOpenChange={props.onTechnicalDetailsOpenChange}
      />
    </View>
  );
}
