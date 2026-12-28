import { cleanup, computed, effect, List, untracked, View } from "nsh";
import type { ListRef, ViewRef } from "nsh";

import { liveSelectionMenuProps } from "./live-selection";
import { selectionCommentDictation } from "../lib/dictation/selection-comment-dictation";
import { TextSelectionMenu } from "../ui/text-selection-menu";

import { ChatHistoryHeader } from "../ui/chat-history-header";
import { NoticeRow } from "./NoticeRow";
import { OriginRow } from "./OriginRow";
import { CardRow } from "./CardRow";
import { PageRow } from "./PageRow";
import type { Row } from "./rows";
import type { PromptContext } from "./message-contexts";
import { ReplyLinks } from "./reply-links";
import { OpenChatLink } from "../ui/chat-external-link";
import { OpenSession } from "../ui/tool-result-parts";
import { drawByKind } from "./draw-by-kind";
import { ROW_ESTIMATE } from "./follow-end";
import { FoldRow, FooterRow, GroupRow, ReasoningRow, TextRow, ToolRow, UserRow } from "./TranscriptRows";
import { withWorkflowCards } from "./WorkflowCallCards";
import { chatTextSelection, scrollBarPressed } from "../desktop/first-keys";
import { givenProps } from "../ui/given-props";
import type { TranscriptProps } from "./transcript-view-model";
import { HISTORY_REACH_VIEWPORTS } from "./transcript-view-model";
import { createTranscriptScroll } from "./transcript-scroll";

export { type TranscriptView, messageColumnWidth } from "./transcript-view-model";

const asUser = (row: Row) => (row.kind === "user" ? row : null);
const asOrigin = (row: Row) => (row.kind === "origin" ? row : null);
const asFold = (row: Row) => (row.kind === "fold" ? row : null);
const asGroup = (row: Row) => (row.kind === "group" ? row : null);
const asTool = (row: Row) => (row.kind === "tool" ? row : null);
const asReasoning = (row: Row) => (row.kind === "reasoning" ? row : null);
const asText = (row: Row) => (row.kind === "text" ? row : null);
const asNotice = (row: Row) => (row.kind === "notice" ? row : null);
const asPage = (row: Row) => (row.kind === "page" ? row : null);
const asCard = (row: Row) => (row.kind === "card" ? row : null);
const asFooter = (row: Row) => (row.kind === "footer" ? row : null);
const FOLLOW_ANY_DISTANCE = 1_000_000;
const NO_CONTEXTS: readonly PromptContext[] = [];

export function Transcript(props: TranscriptProps) {
  const scroll = createTranscriptScroll(props);
  const {
    filePreview, replyLinks, linkChipsOf, promptText, store, follow, hovered, openNoticeSession, toggleFold, toggle, openRowSession, placeOf,
    tableExpansion, selection, sessionDirectory, uiBlocks, pageRuntimeGeneration, revealPageNote, revealWaitingCard, guests, viewport, hoverPause, viewportWidth,
    reportGeometry, view, stickyPrompts, initialScrollAtEnd, keepsEnd, onScroll, history, nearStart, wheel, drag, takeViewport,
    startPadding, endPadding, motions, gapBelow, gutterClass, gutterStyle, leftOut, rowWidth, cells,
  } = scroll;
  const commentDictation = selection ? selectionCommentDictation() : undefined;
  const drawRow = (row: () => Row) => drawByKind(row, (as) =>
    as(asUser, (r) => (
      <UserRow
            row={r}
            onOpenFile={filePreview.open}
            contexts={() => props.contextsOf?.(r().messageId) ?? NO_CONTEXTS}
            linkChips={() => linkChipsOf(props.contextsOf?.(r().messageId) ?? NO_CONTEXTS, () => promptText(r()), () => r().files)}
            search={store.search}
            onExpand={follow.expand}
            selection={props.selectionOf ? () => props.selectionOf?.({ kind: "prompt", messageId: r().messageId }) ?? null : undefined}
            actions={props.peek ? <View class="h-3" /> : props.renderActions?.(r, () => hovered()?.key === r().key)}
          />
    ))
    ?? as(asOrigin, (r) => (
      <OriginRow
            row={r}
            text={() => [...(props.contextsOf?.(r().messageId) ?? NO_CONTEXTS).map(({ part }) => part.text), promptText(r())].filter(Boolean).join("\n")}
            openSession={openNoticeSession}
            onExpand={follow.expand}
          />
    ))
    ?? as(asFold, (r) => (
      <FoldRow row={r} onToggle={() => toggleFold(r())} />
    ))
    ?? as(asGroup, (r) => (
      <GroupRow row={r} onToggle={() => toggleFold(r())} onMore={() => toggle({ ...r(), open: r().more?.open === true }, () => store.toggleGroupMore(r()))} />
    ))
    ?? as(asTool, (r) => withWorkflowCards(() => r().workflows, () => store.session()?.id ?? "", () => (
      <OpenSession.Provider value={(sessionId, directory) => { store.keepOpen(r()); openRowSession(sessionId, directory); }}>
        <ToolRow row={r} filePanelDirectory={props.filePanelDirectory} directory={sessionDirectory}
          sessionID={() => store.session()?.id ?? ""} siblingCalls={() => store.siblingCalls(r().partId)} notices={store.notices} working={store.running}
          onToggle={() => toggle(r(), () => store.toggle(r()))} onInspect={() => store.keepOpen(r())} />
      </OpenSession.Provider>
    )))
    ?? as(asReasoning, (r) => (
      <ReasoningRow row={r} onToggle={() => toggle(r(), () => store.toggle(r()))} />
    ))
    ?? as(asText, (r) => (
      <TextRow row={r} place={placeOf} phone={props.phone} peek={props.peek} tableExpansion={props.expandTables ? tableExpansion : undefined} search={store.search} quotes={store.quotes} onSelect={selection ? undefined : store.select} selected={selection} uiBlocks={uiBlocks}
        selection={props.selectionOf ? () => (r().depth === 0 ? props.selectionOf?.({ kind: "answer", turnId: r().turnId }) ?? null : null) : undefined} />
    ))
    ?? as(asNotice, (r) => (
      <NoticeRow row={r} openSession={openNoticeSession} sessionID={() => store.session()?.id ?? ""}
        directory={sessionDirectory} filePanelDirectory={props.filePanelDirectory} rewind={props.runRewind} />
    ))
    ?? as(asPage, (r) => (
      <Each
          of={[{ key: JSON.stringify([pageRuntimeGeneration(), store.session()?.id, r().key]), row: r() }]}
          key={(page) => page.key}
        >
          {(page) => (
            <PageRow
              row={() => page().row}
              sessionId={() => store.session()?.id ?? ""}
              directory={() => sessionDirectory() || null}
              revealNote={(view) => { void revealPageNote(page().row.key, view); }}
            />
          )}
        </Each>
    ))
    ?? as(asCard, (r) => (
      <Each
          of={[{ key: JSON.stringify([pageRuntimeGeneration(), store.session()?.id, r().key]), row: r() }]}
          key={(card) => card.key}
        >
          {(card) => (
            <CardRow
              row={() => card().row}
              sessionId={() => store.session()?.id ?? ""}
              directory={() => sessionDirectory() || null}
              onWaiting={revealWaitingCard}
            />
          )}
        </Each>
    ))
    ?? as(asFooter, (r) => (
      <FooterRow row={r} errorOnly={props.peek} directory={() => props.filePanelDirectory?.() || sessionDirectory()}
        turn={() => ({ sessionId: store.session()?.id ?? null, turnId: store.rows().at(-1)?.turnId === r().turnId ? undefined : r().turnId })}
        actions={props.renderActions?.(r, () => hovered()?.kind === "answer" && hovered()?.turn === r().turnId)} />
    )));

  // The opaque background lets Chromium scroll the list on the compositor
  // at 1x and keep LCD text (patches/nsh/web-compositor-scroll.md).
  return (
    <>
    {selection && guests ? (
      <TextSelectionMenu
        {...liveSelectionMenuProps(() => store.session()?.id ?? null, () => sessionDirectory() || null)}
        selectionActions={guests.actions()}
        runSelectionAction={guests.run}
        commentDictation={commentDictation}
        containerRef={viewport}
        readingKey={selection.answer() ?? ""}
        textSelection={selection.driver}
      />
    ) : null}
    <ReplyLinks.Provider value={replyLinks}>
    <OpenChatLink.Provider value={replyLinks.open}>
    <View ref={selection?.within} class="min-h-0 flex-1 selection:bg-interactive-selection" selectable={selection !== undefined} onSelectionChange={selection ? (change) => { chatTextSelection(change.text); selection.observe(change); } : undefined}
      onTouchStartCapture={hoverPause.press} onTouchEndCapture={hoverPause.release} onTouchCancelCapture={hoverPause.release} onMouseMove={hoverPause.moved()}>
    <List
      keptIndices={selection?.held()}
      onLayout={({ bounds }) => {
        if (props.expandTables || props.selecting) viewportWidth.set(bounds.size.width);
        scroll.viewportHeight = bounds.size.height;
        follow.grew();
        reportGeometry();
      }}
      ref={(node: ListRef) => {
        scroll.list = node;
        viewport.set(node);
        props.onView?.(view);
      }}
      each={store.list()}
      keyExtractor={(row: Row) => row.key}
      stickyHeaderIndices={stickyPrompts() ? store.sticky() : []}
      estimatedItemSize={ROW_ESTIMATE}
      initialScrollAtEnd={initialScrollAtEnd}
      maintainVisibleContentPosition={{ autoscrollToBottomThreshold: keepsEnd() ? FOLLOW_ANY_DISTANCE : undefined }}
      onScroll={onScroll}
      onLoadMoreAtStart={history ? () => nearStart.set(true) : undefined}
      loadMoreAtStartThreshold={HISTORY_REACH_VIEWPORTS}
      onWheel={wheel}
      onScrollDragStart={() => { scrollBarPressed(); drag(); }}
      scrollEventThrottle={100}
      testID={props.testID ?? "transcript"}
      focusable={props.onFocusChange !== undefined}
      onFocus={() => props.onFocusChange?.(true)}
      onBlur={() => props.onFocusChange?.(false)}
      header={() => (
        <View ref={(node: ViewRef) => { scroll.contentStart = node; }} style={hoverPause.contentStyle()}>
          {history ? (
            <ChatHistoryHeader
              buttonTestID={history.testID}
              shown={nearStart() && history.hasOlder()}
              loading={history.loading()}
              onLoadOlder={() => {
                takeViewport();
                history.loadOlder();
              }}
            />
          ) : null}
        </View>
      )}
      footer={() => (
        <View
          onLayout={({ bounds }) => {
            if (bounds.size.height !== scroll.footerHeight) follow.remeasure();
            scroll.footerHeight = bounds.size.height;
            reportGeometry();
          }}
          style={hoverPause.contentStyle()}
        >
          <View ref={(node: ViewRef) => { scroll.rowsEnd = node; }} />
          {props.footer?.()}
          <View ref={(node: ViewRef) => { scroll.contentEnd = node; }} />
        </View>
      )}
      class={props.peek ? "flex-1" : "flex-1 bg-background"}
      contentStyle={{ paddingTop: startPadding(), paddingBottom: endPadding() }}
    >
      {(row: () => Row) => {
        let height = 0;
        let cellHeight = -1;
        let cellKey = "";
        const withheld = () => motions.withheld(row().key);
        effect(() => {
          const { key } = row();
          if (height > 0) untracked(() => motions.assumed(key, height));
        });
        const prompt = computed(() => {
          const current = row();
          if (current.kind !== "user") return null;
          const cards = props.contextsOf?.(current.messageId) ?? NO_CONTEXTS;
          return { row: current, parts: JSON.stringify([current.partIds, current.files.map((file) => file.id), cards.map(({ part }) => part.id)]) };
        });
        let shownPrompt: ReturnType<typeof prompt> = null;
        effect(() => {
          const before = shownPrompt;
          const now = prompt();
          shownPrompt = now;
          if (before && now && before.row.key === now.row.key && before.parts !== now.parts) untracked(() => motions.regrow(now.row));
        });
        const enter = () => {
          const current = row();
          if (current.kind === "user" || current.kind === "footer" || current.kind === "page" || current.kind === "card" || (current.kind === "text" && current.depth === 0)) {
            hovered.set({ key: current.key, turn: current.turnId, kind: current.kind === "user" ? "user" : "answer" });
          }
        };
        const leave = () => {
          if (hovered()?.key === row().key) hovered.set(null);
        };
        const cellLook = givenProps({
          get testID() { return `transcript-row-${row().key}`; },
          get class() { return `w-full shrink-0 ${gapBelow(row())}`; },
          get onMouseEnter() { return props.renderActions ? enter : undefined; },
          get onMouseLeave() { return props.renderActions ? leave : undefined; },
        });
        return (
          <View
            class={`w-full ${props.rowClass ?? (props.selecting?.() ? "" : "bg-background")}`}
            style={hoverPause.contentStyle()}
            onLayout={({ bounds }) => {
              const { key } = row();
              const sameRow = key === cellKey;
              cellKey = key;
              if (bounds.size.height === cellHeight) {
                if (!sameRow) follow.remeasure();
                return;
              }
              const by = cellHeight < 0 ? 0 : bounds.size.height - cellHeight;
              cellHeight = bounds.size.height;
              follow.grew(by, sameRow && by !== 0);
              reportGeometry();
            }}
          >
            <View class={`w-full items-center ${gutterClass()}`} style={[gutterStyle(), motions.styleOf(row().key)]}>
              <View
                {...cellLook}
                style={leftOut(row()) ? { ...rowWidth(), opacity: 0.4, pointerEvents: "none" } : rowWidth()}
                ref={(node: ViewRef) => {
                  const cell = { view: node, row };
                  cells.add(cell);
                  cleanup(() => cells.delete(cell));
                }}
                onLayout={({ bounds }) => {
                  if (!untracked(withheld)) {
                    height = bounds.size.height;
                    motions.measured(untracked(row).key, height);
                  }
                }}
              >
                <If when={!withheld()}>{drawRow(row)}</If>
              </View>
            </View>
            <Each of={motions.closingAfter(row().key)} key={(box) => box.key}>
              {(box) => (
                <View class={`w-full items-center ${gutterClass()}`} style={[gutterStyle(), { pointerEvents: "none" }, box().style()]} accessibilityElementsHidden>
                  <Each of={box().rows} key={(left) => left.key}>
                    {(left) => <View class={`w-full shrink-0 ${gapBelow(left())}`} style={rowWidth()}>{drawRow(left)}</View>}
                  </Each>
                </View>
              )}
            </Each>
          </View>
        );
      }}
    </List>
    </View>
    </OpenChatLink.Provider>
    </ReplyLinks.Provider>
    {filePreview.view()}
    {replyLinks.dialog}
    </>
  );
}
