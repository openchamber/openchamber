import { cleanup, computed, effect, reduceMotion, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";

import { countIn } from "@/components/chat/engine/native/rows/foldLabel";

import { direction, locale, t, template } from "../lib/i18n";
import { phoneSurface } from "../host/phone-surface";
import { toolRowText } from "../ui/tool-row-text";
import { activityPhrases, foldTitle } from "./activity-summary";
import { createFoldLabelMotion, revealMask, type LabelClause, type LabelPiece } from "./fold-label-motion";
import type { Summary } from "./rows";

export const countText = () => (phoneSurface() ? toolRowText() : "text-[12.5px] leading-[18px]");
const TONE = { title: "text-tools-title", description: "text-tools-description", faint: "text-tools-description opacity-70" };
const NODE_GAP = 6;
const DIFF_GAP = 4;
const gapClass = (gap: number) => (gap === NODE_GAP ? "ps-1.5" : gap === DIFF_GAP ? "ps-1" : "");

export function Counts(props: { additions: () => number; deletions: () => number }) {
  return (
    <If when={props.additions() + props.deletions() > 0}>
      <View class="shrink-0 flex-row items-baseline gap-1 whitespace-nowrap">
        <Text class={`${countText()} text-status-success`}>{`+${props.additions()}`}</Text>
        <Text class={`${countText()} text-status-error`}>{`−${props.deletions()}`}</Text>
      </View>
    </If>
  );
}

const clause = (id: string, text: string, tone: LabelClause["tone"], gap: number, more: Partial<LabelClause> = {}): LabelClause => ({
  id, lead: "", text, frame: "", counts: [], tone, gap, ...more,
});
const counted = (pattern: string, text: string, value: number | null) => {
  const found = value === null ? null : countIn(pattern, text, value);
  return { counts: found ? [found] : [] };
};

function activityClauses(summary: Summary): LabelClause[] {
  const clauses: LabelClause[] = [];
  const { files, additions, deletions } = summary;
  if (files > 0) {
    const key = files === 1 ? "chat.liveActivity.changedFile" : "chat.liveActivity.changedFiles";
    const text = t(key, { count: files });
    clauses.push(clause("files", text, "title", NODE_GAP, counted(template(key), text, files)));
    if (summary.countsComplete && additions + deletions > 0) {
      clauses.push(clause("diff", `+${additions} −${deletions}`, "title", DIFF_GAP, {
        frame: "+−", diff: { additions, deletions },
        counts: [{ prefix: "", value: additions, suffix: "" }, { prefix: "", value: deletions, suffix: "" }],
      }));
    }
  }
  activityPhrases(summary).forEach((phrase, index) => {
    const first = index === 0;
    clauses.push(clause(phrase.id, phrase.text, first && files === 0 ? "title" : "description", first ? NODE_GAP : 0, {
      lead: first && files === 0 ? "" : " · ", ...counted(template(phrase.key), phrase.text, phrase.count),
    }));
  });
  return clauses;
}

export const groupClauses = (summary: Summary): LabelClause[] => activityClauses(summary);

export function foldClauses(summary: Summary, live: boolean, hidden: number): LabelClause[] {
  const title = foldTitle(summary, live);
  if (title === "thinking") return [clause("thinking", t("chat.reasoningTrace.thinking"), "title", NODE_GAP)];
  const clauses = title === "working"
    ? [clause("working", t("chat.liveActivity.working"), "title", NODE_GAP)]
    : [clause("worked", `${t("chat.exchange.worked")} ·`, "title", NODE_GAP), ...activityClauses(summary)];
  if (hidden > 0) {
    const text = `· ${t("chat.exchange.hiddenSteps", { count: hidden })}`;
    clauses.push(clause("hidden", text, "faint", NODE_GAP, counted(`· ${template("chat.exchange.hiddenSteps")}`, text, hidden)));
  }
  return clauses;
}

const PHRASES = new Set(["commands", "subagents", "explored", "researched", "steps"]);

const leadOf = (item: LabelClause) => (item.gap > 0 ? item.lead.trimStart() : item.lead);

function ClauseView(props: { clause: LabelClause }): JSX.Element {
  return props.clause.diff ? (
    <Counts additions={() => props.clause.diff?.additions ?? 0} deletions={() => props.clause.diff?.deletions ?? 0} />
  ) : (
    <Text class={`${toolRowText()} whitespace-pre shrink-0 ${TONE[props.clause.tone]}`}>{leadOf(props.clause).replace(/ /g, "\u00a0") + props.clause.text}</Text>
  );
}

function Run(props: { clauses: readonly LabelClause[] }) {
  return (
    <Each of={props.clauses} key={(item) => item.id}>
      {(item) => <View class={`shrink-0 flex-row items-center ${gapClass(item().gap)}`}><ClauseView clause={item()} /></View>}
    </Each>
  );
}

function Piece(props: { piece: LabelPiece }) {
  const { frame } = props.piece;
  if (!frame) return <Run clauses={props.piece.clauses} />;
  const mask = () => revealMask(frame().reach, direction() === "rtl");
  const floats = () => frame().width !== null;
  return (
    <View
      class="relative h-5 shrink-0 flex-row items-center overflow-hidden sm:h-6"
      style={{ width: frame().width ?? undefined, maskImage: mask(), opacity: props.piece.ghost.length > 0 ? 1 : frame().opacity }}
    >
      <If when={props.piece.clauses.length > 0}>
        <View class="absolute inset-y-0 start-0 flex-row items-center" style={{ opacity: frame().opacity }} onLayout={({ bounds }) => props.piece.measured(bounds.size.width)}>
          <Run clauses={props.piece.clauses} />
        </View>
      </If>
      <If when={props.piece.ghost.length > 0}>
        <View
          accessibilityElementsHidden
          class={`flex-row items-center ${floats() ? "absolute inset-y-0 start-0" : "shrink-0"}`}
          style={{ opacity: frame().ghostOpacity, pointerEvents: "none" }}
          onLayout={({ bounds }) => props.piece.ghostMeasured(bounds.size.width)}
        >
          <Run clauses={props.piece.ghost} />
        </View>
      </If>
    </View>
  );
}

export function FoldLabel(props: { rowKey: string; clauses: () => LabelClause[] }) {
  const motion = createFoldLabelMotion((run) => {
    const frame = requestAnimationFrame(run);
    return () => cancelAnimationFrame(frame);
  });
  cleanup(motion.dispose);
  const clauses = computed(() => props.clauses());
  let language: string | null = null;
  effect(() => {
    const next = clauses();
    const key = props.rowKey;
    const spoken = untracked(locale);
    const animate = language === spoken && !untracked(reduceMotion);
    language = spoken;
    untracked(() => motion.show(key, next, animate));
  });
  const phrases = () => clauses().filter((item) => PHRASES.has(item.id));
  const lone = (id: string) => clauses().filter((item) => item.id === id);
  const title = () => clauses().filter((item) => item.id === "thinking" || item.id === "working" || item.id === "worked");
  return (
    <If when={motion.pieces()} else={
      <>
        <Each of={title()} key={(item) => item.id}>{(item) => <ClauseView clause={item()} />}</Each>
        <If when={lone("files").length > 0}>
          <View class="shrink-0 flex-row items-center gap-1">
            <Each of={[...lone("files"), ...lone("diff")]} key={(item) => item.id}>{(item) => <ClauseView clause={item()} />}</Each>
          </View>
        </If>
        <If when={phrases().length > 0}>
          <View testID="activity-description-rest" tooltip={<Text>{phrases().map((item) => item.text).join(" · ")}</Text>} class="min-w-0 shrink">
            <Text class={`min-w-0 truncate whitespace-nowrap ${toolRowText()}`}>
              {phrases().map((item) => <Text class={TONE[item.tone]}>{leadOf(item) + item.text}</Text>)}
            </Text>
          </View>
        </If>
        <Each of={lone("hidden")} key={(item) => item.id}>{(item) => <ClauseView clause={item()} />}</Each>
      </>
    }>
      {(pieces) => (
        <View class="-ms-1.5 min-w-0 shrink flex-row items-center overflow-hidden">
          <Each of={pieces()} key={(piece) => piece.key}>{(piece) => <Piece piece={piece()} />}</Each>
        </View>
      )}
    </If>
  );
}
