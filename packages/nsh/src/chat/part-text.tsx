import { computed, effect, Text, View } from "nsh";
import type { JSX, ViewRef } from "nsh";
import { PartText } from "openchamber-native";
import type { TextViewHighlight } from "openchamber-native";
import type { PartLink, PendingText } from "openchamber-native";

import { parseExtensionInstallLink } from "@/lib/guests/install-link";
import { requestGuestInstall } from "@/lib/guests/install-request";
import { isRunnableLanguage } from "@/lib/opencode/reply-command";
import { getExternalFaviconUrl } from "@/lib/url";
import { touchType } from "../host/touch-type";
import { t } from "../lib/i18n";
import { codeBlockLineWrap, setCodeBlockLineWrap, setTableCellWrap, tableCellWrap } from "../stores/chat-wrap";
import { memo } from "../state/bind";
import type { PartQuotes } from "../stores/transcript-quotes";
import type { PartSearchStore } from "../stores/transcript-search";
import { Button } from "../ui/button";
import { Icon } from "../ui/icon";
import { replyAlertTitle, summaryMarker } from "../ui/markdown-alerts";
import { MarkdownProposal } from "../ui/markdown-fences";
import { LinkFavicon } from "../ui/markdown-link";
import { MermaidDiagram } from "../ui/mermaid-diagram";
import type { TextSelectionRect } from "../ui/text-selection-menu";
import { promptSkillNames } from "./prompt-skills";
import { useMobileAppActions } from "../ui/mobile-app-scope";
import { createPartFileLinks, phoneSurface } from "./file-readers";
import type { GrowingText } from "./growing-text";
import { ChatReplyCommand } from "./reply-command-chat";
import { LiveUiBlock, type LiveUiBlocks } from "./live-ui-block";
import { ReplyLinks } from "./reply-links";
import { createReplyPictures } from "./reply-pictures";

const NO_TERMS: string[] = [];
const NO_LINKS: PartLink[] = [];
const sameHighlights = (one: readonly TextViewHighlight[], other: readonly TextViewHighlight[]) => one.length === other.length
  && one.every((item, at) => item.id === other[at].id && item.start === other[at].start && item.end === other[at].end && item.current === other[at].current);
export const RUNNABLE_FENCES = ["bash", "sh", "shell", "zsh"];

function LinkIcon(props: { link: PartLink }) {
  return () => {
    const src = getExternalFaviconUrl(props.link.url);
    return src ? <LinkFavicon testID="reply-link-icon" src={src} /> : null;
  };
}

function InstallLink(props: { link: PartLink }) {
  const install = () => {
    const link = parseExtensionInstallLink(props.link.url);
    if (link) requestGuestInstall({ source: link.source, confirmed: link.kind === "path" });
  };
  return (
    <Button testID="reply-install-link" variant="outline" size="sm" class="my-1" onPress={install}>
      <Icon name="download" class="size-4" />
      <Text>{props.link.text}</Text>
    </Button>
  );
}

export type TranscriptTableExpansion = {
  width: () => number;
  keys: (partId: string) => string[];
  set: (partId: string, key: string, expanded: boolean) => void;
};

export function ChatPartText(props: {
  partId: string;
  variant: "user" | "assistant" | "reasoning";
  phone?: boolean;
  peek?: boolean;
  tableExpansion?: TranscriptTableExpansion;
  search?: PartSearchStore;
  quotes?: PartQuotes;
  clip?: () => ViewRef | undefined;
  onSelect?: (text: string, rect: TextSelectionRect) => void;
  uiBlocks?: { blocks: LiveUiBlocks; settled: () => boolean };
  settled?: () => boolean;
  pending?: PendingText | null;
  folded?: boolean;
  clamped?: boolean;
  growing?: Pick<GrowingText, "block" | "blockLaidOut">;
  linkChips?: { sessionLinks: string[]; referenceLinks: string[]; chip: (href: string) => JSX.Element } | null;
}) {
  let view: ViewRef | undefined;
  const uiBlocks = props.uiBlocks;
  const mobileActions = useMobileAppActions();
  const replyLinks = ReplyLinks();
  const settled = uiBlocks?.settled ?? props.settled;
  const fileLinks = settled
    ? createPartFileLinks({
      partId: () => props.partId,
      directory: uiBlocks?.blocks.directory ?? (() => replyLinks?.directory() || null),
      settled,
      namesItself: replyLinks?.namesItself,
      showFiles: () => mobileActions()?.openFiles(),
    })
    : null;
  const pictures = createReplyPictures({ partId: () => props.partId, reply: props.variant === "assistant" ? uiBlocks : undefined });
  const search = computed(() => props.search?.partSearch(props.partId) ?? null);
  const highlights = memo(() => [...(props.quotes?.partHighlights(props.partId) ?? [])], sameHighlights);
  const highlighted = computed(() => highlights().length > 0);
  effect(() => {
    const { partId, quotes } = props;
    if (quotes && highlighted()) return () => quotes.dropLayout(partId);
  });
  const replySlot = (slot: "actions" | "output") => (block: { key: string; language?: string | null; code: string }) => {
    const blocks = uiBlocks?.blocks;
    const sessionId = blocks?.sessionId() ?? "";
    const messageId = blocks?.messageOf(props.partId) ?? "";
    if (!blocks || !sessionId || !messageId || props.peek || !isRunnableLanguage(block.language ?? "") || block.code.trim().length === 0) {
      return <View class="w-0 h-0" />;
    }
    return (
      <ChatReplyCommand
        reply={{ sessionId, messageId }}
        directory={blocks.directory() ?? ""}
        language={block.language ?? ""}
        source={block.code}
        blockKey={block.key}
        slot={slot}
        revision={blocks.revision}
        peek={props.peek}
      />
    );
  };
  const reportLayout = (top: number, height: number) => {
    const order = search()?.current ?? null;
    if (order === null) return;
    props.search?.reportLayout({
      partId: () => props.partId,
      order,
      measure: async () => {
        const [part, clip] = await Promise.all([view?.measure() ?? null, props.clip?.()?.measure() ?? null]);
        if (!part) return null;
        const match = { top: part.pagePosition.y + top, height };
        if (!clip) return match;
        const box = { top: clip.pagePosition.y, height: clip.bounds.size.height };
        return match.top < box.top - 1 || match.top + height > box.top + box.height + 1 ? box : match;
      },
    });
  };
  return (
    <>
      <Each of={[props.phone ?? touchType()]} key={(phone) => String(phone)}>
        {(phone) => (
          <PartText
            ref={(node: ViewRef) => {
              view = node;
            }}
            partId={props.partId}
            variant={props.variant}
            phone={phone()}
            searchTerms={search()?.terms ?? NO_TERMS}
            searchCurrent={search()?.current ?? undefined}
            onSearchMatchLayout={({ top, height }) => reportLayout(top, height)}
            highlights={highlights()}
            onHighlightsLayout={({ rects }) => { if (view) props.quotes?.reportLayout(props.partId, view, rects); }}
            codeWrap={codeBlockLineWrap()}
            codeCopyLabel={t("markdownRenderer.code.actions.copyTitle")}
            codeCopiedLabel={t("markdownRenderer.code.actions.copiedTitle")}
            tableCellWrap={tableCellWrap()}
            tableExpand={props.tableExpansion !== undefined}
            tableExpandWidth={props.tableExpansion?.width() ?? 0}
            expandedTableKeys={props.tableExpansion?.keys(props.partId) ?? NO_TERMS}
            tableExpandLabel={t("markdownRenderer.table.actions.expandTitle")}
            tableFitLabel={t("markdownRenderer.table.actions.fitMessageWidthTitle")}
            onTableExpansionChange={({ key, expanded }) => props.tableExpansion?.set(props.partId, key, expanded)}
            onCodeWrapChange={({ wrap }) => setCodeBlockLineWrap(wrap)}
            onTableCellWrapChange={({ wrap }) => setTableCellWrap(wrap)}
            onSelectionChange={({ text, left, top, width, height }) => props.onSelect?.(text, { left, top, width, height })}
            pressableCodes={fileLinks?.pressable() ?? NO_TERMS}
            plainPressableCodes={phoneSurface()}
            onCodePress={(event) => fileLinks?.press(event)}
            onLinkPress={(event) => replyLinks?.press(event, props.variant)}
            fileLinks={fileLinks?.links() ?? NO_LINKS}
            onFileLinkPress={(event) => { if (!fileLinks?.pressLink(event)) replyLinks?.press(event, props.variant); }}
            renderLinkIcon={(link: PartLink) => <LinkIcon link={link} />}
            renderInstallLink={(link: PartLink) => <InstallLink link={link} />}
            renderUiBlock={uiBlocks
              ? (block: { code: string; complete: boolean }) => (
                <LiveUiBlock code={block.code} complete={block.complete} partId={props.partId} settled={uiBlocks.settled()} blocks={uiBlocks.blocks} />
              )
              : undefined}
            renderCodeBlockBeforeActions={props.variant === "assistant" && uiBlocks ? replySlot("actions") : undefined}
            renderCodeBlockBelow={props.variant === "assistant" && uiBlocks ? replySlot("output") : undefined}
            codeBlockSlotLanguages={RUNNABLE_FENCES}
            sessionLinks={props.linkChips?.sessionLinks ?? NO_TERMS}
            referenceLinks={props.linkChips?.referenceLinks ?? NO_TERMS}
            skillNames={props.variant === "user" ? promptSkillNames() : NO_TERMS}
            growingBlock={props.growing?.block()?.index}
            growingHeight={props.growing?.block()?.height ?? 0}
            growingFeather={props.growing?.block()?.feather ?? 0}
            onLastBlockLayout={(block) => props.growing?.blockLaidOut(block)}
            pending={props.pending ?? undefined}
            folded={props.folded}
            clamped={props.clamped === true && (search()?.current ?? null) === null}
            renderLinkChip={props.variant === "user" ? (link: { href: string }) => <>{props.linkChips?.chip(link.href)}</> : undefined}
            renderImage={pictures.image}
            renderImageRow={props.variant === "assistant" ? pictures.row : undefined}
            renderAlertTitle={replyAlertTitle(props.variant === "reasoning")}
            renderSummaryMarker={summaryMarker}
            renderDiff={(block: { code: string; complete: boolean }) => (
              <MarkdownProposal code={block.code} language="diff" isIncomplete={!block.complete} />
            )}
            renderMermaid={(block: { code: string; complete: boolean; number: number }) => (
              <MermaidDiagram code={block.code} language="mermaid" isIncomplete={!block.complete} diagramNumber={block.number} onShowPopup={pictures.showPopup} />
            )}
          />
        )}
      </Each>
      {pictures.viewer}
    </>
  );
}
