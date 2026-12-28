import { cleanup, computed, effect, signal, Text, untracked, View } from "nsh";
import type { JSX, PressEvent, ViewRef } from "nsh";
import { Transcript as NativeTranscript } from "openchamber-native";

import { contextPartClipsWhenCollapsed, contextPartsPastCollapse } from "@/components/chat/message/partUtils";
import { INLINE_TEXT_LINK_STYLE, USER_BUBBLE_TEXT_LINK_CLASS } from "@/components/chat/message/body/userBubbleLinkStyle";
import { parseGeneratedJsonResult } from "@/components/chat/message/parts/generatedJsonResult";
import { shownEffortLabel } from "@/components/chat/mobileControlsUtils";
import { legacyChatQuoteAnchor } from "@/lib/chatQuoteAnchor";
import { fileWithDiffCommentOrigin } from "@/lib/diffCommentOrigin";
import { openSessionLink } from "@/lib/router/openSessionFromRoute";
import { readSourceControlProvider } from "@/lib/source-control/providers/registry";
import { useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";
import { promptSkillNames } from "./prompt-skills";
import { QuoteHighlights } from "./quote-highlights";
import { phoneSurface } from "../host/phone-surface";
import { touchType } from "../host/touch-type";
import { t } from "../lib/i18n";
import { formatTurnDuration } from "../lib/timeFormat";
import { turnFooterModel } from "../lib/turn-footer-model";
import { select } from "../state/bind";
import { loadedFonts } from "../state/loaded-fonts";
import type { PartQuotes } from "../stores/transcript-quotes";
import type { PartSearchStore } from "../stores/transcript-search";
import { GeneratedJsonResultCard } from "../ui/generated-json-result-card";
import { ErrorContent } from "../ui/assistant-message-body";
import { AssistantTurnFooterFactsRow } from "../ui/assistant-turn-footer";
import { BusyDots } from "../ui/busy-dots";
import { Checkbox } from "../ui/checkbox";
import { Icon, type IconName } from "../ui/icon";
import { PromptOriginLink } from "../ui/prompt-origin-link";
import { toolRowText } from "../ui/tool-row-text";
import UserContextPart from "../ui/parts-user-context-part";

import type { TranscriptSelection } from "./live-selection";
import { PromptFiles } from "./PromptFiles";
import type { OpenPromptFile } from "./prompt-file-preview";
import { SteerWaitOutline } from "../ui/steer-wait-outline";
import type { RoundedBox } from "@/hooks/useRoundedBox";
import { ReplyBlocks, type LiveUiBlocks } from "./live-ui-block";
import { BUBBLE_CORNERS, useShownSteerWait } from "./steer-wait";
import { useOriginTitle } from "./origin-title";
import { ChatPartText, type TranscriptTableExpansion } from "./part-text";
import { withCards, type PromptContext } from "./message-contexts";
import type { PromptLinkChips } from "./prompt-link-chips";
import { createCitedFiles } from "./cited-files";
import { pendingPromptText } from "./pending-prompts";
import { FoldLabel, foldClauses, groupClauses } from "./FoldLabel";
import { createGrowingText } from "./growing-text";
import type { Summary } from "./rows";
import { FooterChangedFiles } from "./FooterChangedFiles";
import { Disclosure } from "../ui/motion/disclosure";
import { prefersReducedMotion, type MotionPlace } from "../ui/motion/height-motion";
import { chatText, rem } from "../ui/root-size";
import { BlockBody } from "../ui/tool-block-line";
import { REASONING_BODY_MS } from "../ui/reasoning-body";
import { ToolScrollableSection } from "../ui/tool-scrollable-section";
import type { Of } from "./transcript-row-parts";
import { RowGlyph, indent, Guides } from "./transcript-row-parts";

export { ToolRow } from "./TranscriptToolRow";

/** A row's selection state while the transcript selects messages; null outside that mode. */
export type RowSelection = { selected: boolean; toggle: (event?: PressEvent) => void };

/**
 * React's MessageSelectionMark (`components/chat/messageSelection`): the checkbox stands in a
 * gutter at the start of the message column, offset from the column's content edge by the
 * gutter's width minus a quarter rem, so it never moves the message it belongs to.
 */
function SelectionMark(props: { kind: "prompt" | "answer"; selection?: () => RowSelection | null; showCheckbox?: () => boolean }) {
  const selecting = computed(() => Boolean(props.selection?.()));
  const checkboxShown = computed(() => props.showCheckbox?.() !== false);
  const toggle = (event?: PressEvent) => untracked(() => props.selection?.())?.toggle(event);
  return () => {
    if (!selecting()) return null;
    const cover = <View class="absolute inset-0 z-10 cursor-pointer" role="none" focusable={false} accessibilityElementsHidden onPress={toggle} />;
    if (!checkboxShown()) return cover;
    return (
      <>
      {cover}
      <View class={`absolute -start-9 z-10 size-5 items-center justify-center ${props.kind === "prompt" ? "top-[0.9375rem]" : "top-[0.1875rem]"}`}>
        <Checkbox
          checked={props.selection?.()?.selected ?? false}
          onChange={() => toggle()}
          ariaLabel={t(props.kind === "prompt" ? "chat.messageSelection.selectPrompt" : "chat.messageSelection.selectAnswer")}
          class="size-4 min-h-4 min-w-4"
          iconClass="scale-[1.2]"
        />
        <View class="absolute inset-0 cursor-pointer" role="none" focusable={false} accessibilityElementsHidden onPress={toggle} />
      </View>
      </>
    );
  };
}

function SelectionTint(props: { class: string; group: "prompt" | "answer"; selection?: () => RowSelection | null }) {
  return () => {
    const selection = props.selection?.() ?? null;
    if (!selection) return null;
    const hover = props.group === "prompt" ? "group-hover/prompt-unit:bg-interactive-hover" : "group-hover/answer-unit:bg-interactive-hover";
    return <View accessibilityElementsHidden style={{ pointerEvents: "none" }}
      class={`absolute transition-colors duration-[120ms] ease-out ${props.class} ${selection.selected ? "bg-interactive-selection" : hover}`} />;
  };
}

const META = "text-[12.5px] leading-[18px]";
const foldLine = () => `group/fold w-full min-w-0 flex-row items-center gap-1.5 rounded-xl py-1.5 pe-2 ps-px sm:py-1 max-[1025px]:pointer-coarse:min-h-9 text-tools-description ${toolRowText()}`;

type ActivityKind = "edit" | "run" | "explore" | "other";
const GROUP_ICON: Record<ActivityKind, IconName> = { edit: "group-edit", run: "group-run", explore: "group-explore", other: "group-other" };
const activityKind = (summary: Summary): ActivityKind =>
  summary.files > 0 ? "edit" : summary.commands > 0 ? "run" : summary.explored || summary.searchedWeb ? "explore" : "other";

// React's FoldLineView icon box: the row's icon, its caret on hover, the open caret once expanded.
function FoldIcon(props: { icon: () => IconName; open: () => boolean }) {
  return (
    <View class="relative size-3.5 shrink-0 text-tools-icon">
      <If when={props.open()} else={
        <>
          <Icon name={props.icon()} class="absolute inset-0 size-3.5 group-hover/fold:opacity-0 group-focus-visible/fold:opacity-0" />
          <Icon name="arrow-right-s" class="absolute inset-0 size-3.5 opacity-0 group-hover/fold:opacity-100 group-focus-visible/fold:opacity-100" />
        </>
      }>
        <Icon name="arrow-down-s" class="absolute inset-0 size-3.5" />
      </If>
    </View>
  );
}

const userLineHeight = () => (touchType() ? rem(1.625) : chatText(24));
const MICRO = "text-[12px] leading-[17px]";
const KEPT_NATURAL_HEIGHTS = 4000;
// A prompt's text height from its last layout, by message. The list recycles a cell for another prompt and keeps
// the row's component (`If` renders once per change of truthiness), so the row reads the height of the prompt it
// shows now: its clip and toggle are right in its first layout, not one layout later, when the row would grow or
// shrink under the user's eyes.
type NaturalSize = { height: number; width: number; place: string };
type NaturalSizes = { folded?: NaturalSize; open?: NaturalSize };
const naturalSizes = new Map<string, NaturalSizes>();
const rememberNaturalSize = (messageId: string, kind: keyof NaturalSizes, size: NaturalSize) => {
  const known = naturalSizes.get(messageId);
  naturalSizes.delete(messageId);
  naturalSizes.set(messageId, { ...known, [kind]: size });
  const oldest = naturalSizes.size > KEPT_NATURAL_HEIGHTS ? naturalSizes.keys().next().value : undefined;
  if (oldest !== undefined) naturalSizes.delete(oldest);
};

let knownSkills = "";
let skillsVersion = 0;
const skillsKey = computed(() => {
  const names = promptSkillNames().join(" ");
  if (names !== knownSkills) {
    knownSkills = names;
    skillsVersion += 1;
  }
  return skillsVersion;
});

const enteredPrompts = new Set<string>();

export function UserRow(props: {
  row: () => Of<"user">;
  onOpenFile?: OpenPromptFile;
  contexts: () => readonly PromptContext[];
  linkChips?: () => PromptLinkChips | null;
  search?: PartSearchStore;
  actions?: JSX.Element;
  /** The gutter checkbox while the transcript selects messages. */
  selection?: () => RowSelection | null;
  /** The collapsed prompt is about to open. */
  onExpand?: () => void;
}) {
  const collapsible = select(useUIStore, (state) => state.collapsibleUserMessages);
  const uiFont = select(useUIStore, (state) => state.uiFont);
  const customUiFont = select(useUIStore, (state) => state.customUiFont);
  const monoFont = select(useUIStore, (state) => state.monoFont);
  const customMonoFont = select(useUIStore, (state) => state.customMonoFont);
  // The prompt expanded in this cell, so a recycled cell shows the next prompt collapsed.
  const expandedMessage = signal<string | null>(null);
  const expanded = () => expandedMessage() === props.row().messageId;
  const setExpanded = (open: boolean) => {
    if (open) props.onExpand?.();
    expandedMessage.set(open ? props.row().messageId : null);
  };
  const measuredSizes = signal(0);
  const sizes = () => {
    measuredSizes();
    return naturalSizes.get(props.row().messageId);
  };
  const naturalHeight = () => (sizes()?.folded ?? sizes()?.open)?.height ?? 0;
  const rowWidth = signal(0);
  const cards = computed(() => withCards(props.contexts()));
  const linkChips = computed(() => {
    const chips = props.linkChips?.() ?? null;
    return chips && { ...chips, chip: (href: string) => chips.chip(href, chippedFiles) };
  });
  const place = computed(() => [
    rowWidth(), userLineHeight(), uiFont(), customUiFont(), monoFont(), customMonoFont(), loadedFonts(), skillsKey(),
    ...props.row().partIds, ...(linkChips()?.sessionLinks ?? []), ...(linkChips()?.referenceLinks ?? []),
  ].join("\n"));
  const links = () => linkChips()?.cards ?? [];
  const showsText = () => !props.row().blank || (cards().length === 0 && links().length === 0 && props.row().files.length === 0 && !props.row().origin);
  const truncated = () => showsText() && collapsible() && naturalHeight() > userLineHeight() * 2 + 0.5;
  const collapsed = () => collapsible() && !expanded();
  const clamped = () => collapsed() && truncated() && sizes()?.folded?.place === place();
  let textBox: ViewRef | undefined;
  const bubble = signal<RoundedBox | null>(null);
  const bubbleWidth = computed(() => bubble()?.width ?? 0);
  const { chippedFiles, tiles } = createCitedFiles(() => props.row().files, () => collapsed() && truncated(), bubbleWidth, () => textBox);
  const id = (suffix: string) => `user-message-${props.row().messageId}-${suffix}`;

  effect(() => {
    if (!collapsible()) expandedMessage.set(null);
  });
  // Another prompt in this cell: the one before starts collapsed when it comes back, as a row scrolled out does.
  effect(() => {
    const messageId = props.row().messageId;
    if (untracked(expandedMessage) !== messageId) expandedMessage.set(null);
  });
  const entering = signal(false);
  effect(() => {
    const { messageId, partIds } = props.row();
    if (enteredPrompts.has(messageId) || !untracked(() => partIds.some((partId) => pendingPromptText(partId) !== null))) {
      entering.set(false);
      return;
    }
    enteredPrompts.add(messageId);
    if (prefersReducedMotion()) return;
    entering.set(true);
    const frame = requestAnimationFrame(() => entering.set(false));
    return () => cancelAnimationFrame(frame);
  });
  const quoteHighlights = QuoteHighlights();
  const waits = useShownSteerWait(() => props.row().messageId, () => props.row().steering, () => props.row().created);
  let laidOut: { width: number; height: number } | undefined;
  let drawnClamped = false;
  let drawnFolded: boolean | undefined;
  let sizeDue = false;
  const keepSize = () => untracked(() => {
    if (!laidOut || drawnClamped || rowWidth() === 0) return;
    const { messageId } = props.row();
    const kind = collapsed() ? "folded" : "open";
    const known = naturalSizes.get(messageId)?.[kind];
    const size = { ...laidOut, place: place() };
    if (known?.height === size.height && known.width === size.width && known.place === size.place) return;
    rememberNaturalSize(messageId, kind, size);
    measuredSizes.set(measuredSizes() + 1);
  });
  const measure = ({ width, height }: { width: number; height: number }) => {
    laidOut = { width, height };
    keepSize();
  };
  effect(() => {
    const folded = collapsed();
    if (drawnFolded !== undefined && drawnFolded !== folded) sizeDue = true;
    drawnFolded = folded;
    if (clamped()) {
      drawnClamped = true;
      sizeDue = false;
      return;
    }
    if (!drawnClamped && !sizeDue) return;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        drawnClamped = false;
        sizeDue = false;
        keepSize();
      });
    });
    return () => cancelAnimationFrame(frame);
  });
  const expandFromText = () => {
    if (collapsed() && truncated()) setExpanded(true);
  };
  const textLines = () => (!showsText() ? 0 : naturalHeight() > userLineHeight() * 1.5 ? 2 : 1);
  const pastCollapse = computed(() => (collapsed() ? contextPartsPastCollapse(cards().map(({ part }) => part), textLines()) : null));
  const hiddenContexts = () => pastCollapse()?.size ?? 0;
  const shownContexts = () => cards().filter(({ part }) => !pastCollapse()?.has(part));
  const clipsContext = () => shownContexts().some(({ part }) => contextPartClipsWhenCollapsed(part));
  const showToggle = () => collapsible() && (expanded() || truncated() || hiddenContexts() > 0 || clipsContext());
  const filenames = () => props.row().files.flatMap((file) => (file.target ? [file.target] : []));
  const footerText = () => (touchType() ? "text-[16px] leading-[23px]" : MICRO);
  const originTitle = useOriginTitle(() => props.row().origin);
  const pendingText = (partId: string) => {
    const text = pendingPromptText(partId);
    return text === null ? null : { text, files: filenames() };
  };
  const toggleLabel = () => hiddenContexts() > 0
    ? t("chat.message.userText.showMoreHidden", { count: hiddenContexts() })
    : t(expanded() ? "chat.message.userText.showLess" : "chat.message.userText.showMore");

  return (
    <View onLayout={({ bounds }) => rowWidth.set(bounds.size.width)} class={`items-end ${phoneSurface() ? "pt-2" : "pt-4"}`}>
      <View class={`group/prompt-unit relative w-full items-end transition-[opacity,transform] duration-300 ease-out ${entering() ? "opacity-0 translate-y-2" : "opacity-100 translate-y-0"}`}>
        <SelectionMark kind="prompt" selection={props.selection} />
      <View onLayout={({ bounds }) => bubble.set({ ...BUBBLE_CORNERS, width: bounds.size.width, height: bounds.size.height })} class={`max-w-[85%] rounded-xl rounded-br-sm border ${waits() ? "border-transparent" : "border-primary/5"} bg-chat-user-message-bg px-5 py-3`}>
        <SelectionTint group="prompt" class="inset-0 rounded-xl rounded-br-sm" selection={props.selection} />
        <If when={waits()}>
          <View class="absolute size-px select-none overflow-hidden opacity-0" accessibilityLiveRegion="polite"><Text>{t("chat.messageBody.status.waitingForAgent")}</Text></View>
          <SteerWaitOutline testID={id("waiting")} roundedBox={bubble()} />
        </If>
        <If when={tiles().length + links().length > 0}>
          <PromptFiles messageId={props.row().messageId} testID={id("files")} files={tiles()} onOpen={(file) => props.onOpenFile?.(file, props.row().files)}
            links={links()} onOpenLink={linkChips()?.openCard} alone={!showsText() && cards().length === 0} />
        </If>
        <Each of={shownContexts()} key={(context) => context.part.id}>
          {(context, index) => (
            <UserContextPart
              testID={id(`context-${index()}`)}
              payload={context().payload}
              collapsed={collapsed()}
              onExpand={() => setExpanded(true)}
              attachmentFilenames={filenames()}
              quoteHighlights={quoteHighlights}
              legacyChatQuoteAnchor={legacyChatQuoteAnchor}
              fileWithDiffCommentOrigin={fileWithDiffCommentOrigin}
              changeRequestTerm={(provider) => readSourceControlProvider(provider).terminology.changeRequest}
            />
          )}
        </Each>
        <If when={showsText()}>
          <View
            testID={id("text")}
            ref={(node: ViewRef) => {
              textBox = node;
            }}
            class={`overflow-hidden ${collapsed() && truncated() ? "cursor-pointer" : ""}`}
            style={collapsed() ? { maxHeight: userLineHeight() * 2 } : undefined}
            onPress={expandFromText}
          >
            <View class="shrink-0" style={clamped() ? { minWidth: sizes()?.folded?.width } : undefined} onLayout={({ bounds }) => measure(bounds.size)}>
              <Each of={props.row().partIds} key={(partId) => partId}>
                {(partId) => (
                  <ChatPartText partId={partId()} variant="user" pending={pendingText(partId())} folded={collapsed()} clamped={clamped()} linkChips={linkChips()}
                    search={props.search} clip={() => (collapsed() ? textBox : undefined)} />
                )}
              </Each>
            </View>
          </View>
        </If>
        <If when={showToggle() || props.row().origin}>
          <View testID={id("footer")} class={`mt-1 min-w-0 flex-row items-center justify-end gap-1.5 text-muted-foreground ${footerText()}`}>
            <If when={props.row().origin}>
              {(origin) => <PromptOriginLink origin={origin()} liveTitle={originTitle()} openSessionLink={openSessionLink} testID={id("origin")} />}
            </If>
            <If when={showToggle() && props.row().origin}><Text accessibilityElementsHidden>·</Text></If>
            <If when={showToggle()}>
              <Text
                testID={id("toggle")}
                role="button"
                accessibilityState={{ expanded: expanded() }}
                class={`shrink-0 text-muted-foreground ${footerText()} ${USER_BUBBLE_TEXT_LINK_CLASS}`}
                style={INLINE_TEXT_LINK_STYLE}
                onPress={() => setExpanded(!expanded())}
              >
                {toggleLabel()}
              </Text>
            </If>
          </View>
        </If>
      </View>
      </View>
      {props.actions ?? <View class="h-8 flex-row items-center justify-end pt-2 opacity-0 hover:opacity-100">
        <Text class={`${META} text-muted-foreground`}>{new Date(props.row().created).toLocaleTimeString()}</Text>
      </View>}
    </View>
  );
}

// React's TurnFoldView: "Working…" while live, "Worked ·" and the description once settled, "Thinking" when no tool ran.
export function FoldRow(props: { row: () => Of<"fold">; onToggle: () => void }) {
  return (
    <View role="button" accessibilityState={{ expanded: props.row().open }} onPress={props.onToggle} class={foldLine()}>
      <FoldIcon icon={() => "stack"} open={() => props.row().open} />
      <FoldLabel rowKey={props.row().key} clauses={() => foldClauses(props.row().summary, props.row().live, props.row().hidden)} />
    </View>
  );
}

// React's GroupLineView: the group's description alone, with the live preview control.
export function GroupRow(props: { row: () => Of<"group">; onToggle: () => void; onMore?: () => void }) {
  return (
    <View style={indent(props.row().depth)}>
      <Guides depth={() => props.row().depth} />
      <View class="w-full min-w-0 flex-row items-center gap-1.5">
        <View role="button" accessibilityState={{ expanded: props.row().open }} onPress={props.onToggle} class={`${foldLine()} ${props.row().more ? "shrink" : "flex-1"}`}>
          <FoldIcon icon={() => GROUP_ICON[activityKind(props.row().summary)]} open={() => props.row().open} />
          <FoldLabel rowKey={props.row().key} clauses={() => groupClauses(props.row().summary)} />
        </View>
        <If when={props.row().more}>{(more) => (
          <View role="button" onPress={() => props.onMore?.()} class="shrink-0 flex-row items-center rounded-md px-1 py-1.5 opacity-60 hover:opacity-100 focus-visible:opacity-100 sm:py-1 max-[1025px]:pointer-coarse:min-h-9">
            <Text class={`${toolRowText()} whitespace-nowrap text-tools-description`}>
              {more().open ? t("chat.activityGroup.showLess") : t("chat.activityGroup.showEarlier", { count: more().hidden })}
            </Text>
          </View>
        )}</If>
      </View>
    </View>
  );
}

export function ReasoningRow(props: { row: () => Of<"reasoning">; onToggle: () => void }) {
  const row = props.row;
  return (
    <View style={indent(row().depth)}>
      <Guides depth={() => row().depth} />
      <If when={!row().inline}><View
        role="button"
        accessibilityLabel={t(row().open ? "chat.reasoningTrace.collapseAria" : "chat.reasoningTrace.expandAria")}
        accessibilityState={{ expanded: row().open }}
        onPress={props.onToggle}
        class={`group/tool w-full min-w-0 flex-row items-center gap-1.5 rounded-xl py-1.5 pe-2 ps-px sm:py-1 max-[1025px]:pointer-coarse:min-h-9 ${toolRowText()}`}
      >
        <RowGlyph icon="brain-ai-3" open={row().open} expandable class="h-3.5 text-tools-icon" />
        <View class="shrink-0 flex-row items-center">
          <Text class={`${toolRowText()} text-tools-description`}>{t("chat.reasoningTrace.thinking")}</Text>
          <If when={row().live}><BusyDots class={`${toolRowText()} text-tools-description`} /></If>
        </View>
        <If when={!row().open && !row().live && row().preview}>
          <Text class={`${toolRowText()} min-w-0 flex-1 truncate whitespace-nowrap text-tools-description`}>{row().preview}</Text>
        </If>
      </View></If>
      <Disclosure id={row().key} open={row().open} easeMs={REASONING_BODY_MS} fade>
        <ReasoningBody row={row} onToggle={props.onToggle} />
      </Disclosure>
    </View>
  );
}

function ReasoningBody(props: { row: () => Of<"reasoning">; onToggle: () => void }) {
  const row = props.row;
  const length = signal(0);
  return (
    <BlockBody onToggle={props.onToggle}>
      <ToolScrollableSection maxHeightClass="max-h-80" shadowSize={36} followKey={row().live ? String(length()) : undefined}>
        <View onLayout={({ bounds }) => length.set(bounds.size.height)}><ChatPartText partId={row().partId} variant="reasoning" settled={() => !row().live} /></View>
      </ToolScrollableSection>
    </BlockBody>
  );
}

export function TextRow(props: {
  row: () => Of<"text">;
  /** The phone transcript: the answer takes the mobile web's 16/26 prose. */
  phone?: boolean;
  peek?: boolean;
  tableExpansion?: TranscriptTableExpansion;
  search?: PartSearchStore;
  quotes?: PartQuotes;
  onSelect?: (text: string) => void;
  /** Draws the answer's UI blocks (openui-lang fences) and delivers their answers. */
  uiBlocks?: LiveUiBlocks;
  /** The gutter checkbox on the answer's opening text while the transcript selects messages. */
  selection?: () => RowSelection | null;
  selected?: TranscriptSelection;
  place?: (key: string) => Promise<MotionPlace | null>;
}) {
  const view = signal<ViewRef | null>(null);
  const growing = createGrowingText({
    still: () => (props.tableExpansion?.keys(props.row().partId).length ?? 0) > 0,
    place: props.place ? () => props.place?.(untracked(() => props.row().key)) ?? Promise.resolve(null) : undefined,
  });
  effect(() => {
    const { key, live } = props.row();
    untracked(() => growing.row(key, live));
  });
  cleanup(growing.dispose);
  effect(() => {
    const node = view();
    const key = props.row().key;
    if (node && props.selected?.anchorKey() === key) untracked(() => props.selected?.followAnchor(key, node));
  });
  const result = computed(() => {
    const row = props.row();
    const source = row.live || row.blocks ? null : NativeTranscript.finalizedResultSource(row.partId);
    return source ? parseGeneratedJsonResult(source) : null;
  });
  const margins = () => {
    if (result()) return "my-4";
    const { flushAbove, flushBelow } = props.row();
    return `${flushAbove ? "" : "mt-1"} ${flushBelow ? "" : "mb-1"}`;
  };
  return (
    <View ref={(node: ViewRef) => view.set(node)} class={`group/answer-unit relative ${margins()}`} style={indent(props.row().depth)}>
      <SelectionTint group="answer" class="-inset-x-2.5 -bottom-1.5 -top-1 rounded-xl" selection={props.selection} />
      <SelectionMark kind="answer" selection={props.selection} showCheckbox={() => props.row().opensAnswer === true} />
      <If when={result()} else={<If when={props.uiBlocks && props.row().blocks} else={
        <View style={growing.style()}>
          <View class="shrink-0" onLayout={({ bounds }) => growing.laidOut(bounds.size)}>
            <ChatPartText
              partId={props.row().partId}
              variant="assistant"
              phone={props.phone === true || touchType()}
              peek={props.peek}
              tableExpansion={props.row().depth === 0 ? props.tableExpansion : undefined}
              search={props.search}
              quotes={props.quotes}
              uiBlocks={props.uiBlocks ? { blocks: props.uiBlocks, settled: () => !props.row().live } : undefined}
              onSelect={props.onSelect}
              growing={growing}
            />
          </View>
        </View>
      }>
        {(programs) => <ReplyBlocks programs={programs()} partId={props.row().partId} settled={!props.row().live} blocks={props.uiBlocks} />}
      </If>}>
        {(value) => <GeneratedJsonResultCard result={value()} testID="generated-json-result" />}
      </If>
    </View>
  );
}

export function FooterRow(props: { row: () => Of<"footer">; directory?: () => string; turn?: () => { sessionId: string | null; turnId?: string }; actions?: JSX.Element; errorOnly?: boolean }) {
  const providers = select(useConfigStore, (state) => state.providers);
  const model = () => {
    const row = props.row();
    return turnFooterModel(providers(), row.providerId, row.modelId, row.variant);
  };
  const duration = () => {
    const ms = props.row().durationMs;
    return ms == null ? undefined : formatTurnDuration(ms);
  };
  return (
    <>
      <If when={props.row().error}>{(error) => (
        <ErrorContent
          errorMessage={error().text}
          errorResponseBody={error().responseBody}
          testID={`transcript-turn-${props.row().messageId}`}
        />
      )}</If>
      {props.errorOnly ? (props.turn?.().turnId ? <View class="h-2" /> : null) : <View class="mt-2 mb-1 select-none pb-2">
        {/* React's footer keeps its changed-files row mounted under the facts row, so its column
            always spends the 1.5 gap on it; with no row here the footer would stand 6px shorter. */}
        <AssistantTurnFooterFactsRow
          class="mb-1.5"
          factsClass={touchType() ? "text-[16px] leading-[23px]" : META}
          modelName={model().name}
          providerID={props.row().providerId}
          agentName={props.row().agent || undefined}
          effortLabel={model().variant ? shownEffortLabel(model().variant) : null}
          durationText={duration()}
          timestamp={null}
        >
          {props.actions}
        </AssistantTurnFooterFactsRow>
        <FooterChangedFiles files={() => props.row().changedFiles} directory={props.directory} turn={props.turn} />
      </View>}
    </>
  );
}
