import { effect, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import type { AgentMentionInfo, ToolPopupContent } from "@/components/chat/message/types";
import { isSkillFilePath } from "@/components/chat/work-status/loadedSkills";
import { resolveKnownName } from "@/components/chat/composer/language/prefixTokens";
import { isInvisibleText } from "@/lib/invisibleText";
import {
  INTERACTIVE_REFERENCE_CHIP_CLASS,
  REFERENCE_CHIP_LABEL_CLASS,
  buildAgentMentionUrl,
  type AttachmentCitationLink,
} from "@/lib/messages/inlineMessageLinks";
import { extractTerminalContexts } from "@/lib/messages/terminalContext";
import type { GuestLinkRule } from "@/lib/guests/links";
import type { ContextPartPayload } from "@/lib/messages/contextParts";
import type { FilePart, Part } from "@/lib/opencode/model";
import { getDirectoryForFilePath } from "@/lib/path-utils";
import { useUIStore } from "@/stores/useUIStore";

import { openUrl } from "../host/open-url";
import { t } from "../lib/i18n";
import { select, snapshot } from "../state/bind";
import { glueChipPunctuation, withAttachmentChips, type InlineTextNode } from "./attachment-citation-chips";
import { cx } from "./class-names";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./collapsible";
import { Icon } from "./icon";
import { SimpleMarkdownRenderer } from "./markdown-renderer";
import UserContextPart from "./parts-user-context-part";
import { LineDirectionMark, splitMarkedPlainTextLines, withLineDirectionMarks } from "./plain-text-line-direction";
import { ReferenceLinkChipsContext, withReferenceLinkChips, type ReferenceLinkChips } from "./reference-link-chips";
import { rowTooltip } from "./row-tooltip";
import { ScrollableOverlay } from "./scrollable-overlay";
import { SessionMentionChipsContext, withSessionMentionChips, type SessionMentionChips } from "./session-mention-chips";
import { scaled } from "./root-size";

const LINE_HEIGHT = 24;
const BODY = "text-[14px] leading-[24px]";

const isText = (node: InlineTextNode): node is string => Object(node) instanceof String;

export type UserTextSkill = { name: string; path: string };

export type UserTextPartProps = {
  part: Part;
  isMobile: boolean;
  agentMention?: AgentMentionInfo;
  messageExpanded: boolean;
  onExpandMessage: () => void;
  partIndex: number;
  onTruncationChange: (partIndex: number, truncated: boolean) => void;
  onCollapsedLinesChange: (partIndex: number, lines: number) => void;
  attachmentFilenames: readonly string[];
  attachmentFiles?: readonly FilePart[];
  onShowPopup?: (content: ToolPopupContent) => void;
  sessionMentionChips?: SessionMentionChips;
  referenceLinkChips?: ReferenceLinkChips;
  contextPayload?: ContextPartPayload;
  skills?: readonly UserTextSkill[];
  effectiveDirectory?: string | null;
  skillTokenPattern?: RegExp;
  prepareUserMarkdownContent?: (input: {
    textContent: string;
    agentMention?: AgentMentionInfo;
    skillNames: Set<string>;
    attachments: AttachmentCitationLink[];
    sessionMentions: { chips: SessionMentionChips; origins: readonly string[] };
  }) => string;
  appOwnOrigins?: readonly string[];
  attachmentIconId?: (filename: string) => string;
  isOpenableAttachment?: (filename: string) => boolean;
  onOpenAttachment?: (filename: string) => void;
  onOpenSkillSettings?: (name: string, directory: string | null) => void;
  guestLinks?: readonly GuestLinkRule[] | null;
  testID?: string;
};

const NO_SESSION_MENTIONS: SessionMentionChips = new Map();
const NO_REFERENCE_LINKS: ReferenceLinkChips = new Map();
const NO_SKILLS: readonly UserTextSkill[] = [];

export default function UserTextPart(props: UserTextPartProps) {
  const truncated = signal(false);
  const collapsedLines = signal(1);
  const renderingMode = select(useUIStore, (state) => (state.userMessageRenderingMode === "markdown" ? "markdown" : "plain"));
  const collapsible = select(useUIStore, (state) => state.collapsibleUserMessages);
  const part = (suffix: string) => (props.testID ? `${props.testID}-${suffix}` : undefined);

  const serializedText = () => {
    const current = props.part;
    if ("text" in current && current.text !== undefined && current.text !== null) return String(current.text);
    if ("content" in current && current.content) return String(current.content);
    if ("value" in current && current.value) return String(current.value);
    return "";
  };
  const terminal = () => extractTerminalContexts(serializedText());
  const textContent = () => terminal().visibleText;
  const skillByName = () => new Map((props.skills ?? NO_SKILLS).map((skill) => [skill.name, skill]));
  const sessionMentions = () => props.sessionMentionChips ?? NO_SESSION_MENTIONS;
  const referenceLinks = () => props.referenceLinkChips ?? NO_REFERENCE_LINKS;
  const isOpenable = (filename: string) => props.isOpenableAttachment?.(filename) === true;
  const collapsed = () => collapsible() && !props.messageExpanded;

  const openSkill = (name: string) => {
    const skill = skillByName().get(name);
    if (!skill) return;
    const directory = props.effectiveDirectory ?? null;
    if (!isSkillFilePath(skill.path)) {
      props.onOpenSkillSettings?.(skill.name, directory);
      return;
    }
    snapshot(useUIStore).openContextFile(directory || getDirectoryForFilePath("", skill.path) || "/", skill.path);
  };

  effect(() => {
    if (!collapsible()) truncated.set(false);
  });
  effect(() => {
    const { partIndex, onTruncationChange } = props;
    onTruncationChange(partIndex, truncated());
    return () => onTruncationChange(partIndex, false);
  });
  effect(() => {
    const { partIndex, onCollapsedLinesChange } = props;
    onCollapsedLinesChange(partIndex, props.contextPayload ? 0 : collapsedLines());
    return () => onCollapsedLinesChange(partIndex, 0);
  });

  const measure = (height: number) => {
    if (!collapsible() || props.messageExpanded) return;
    truncated.set(height > scaled(LINE_HEIGHT) * 2 + 0.5);
    collapsedLines.set(height > scaled(LINE_HEIGHT) * 1.5 ? 2 : 1);
  };

  const expand = () => {
    if (collapsible() && !props.messageExpanded && truncated()) {
      truncated.set(true);
      props.onExpandMessage();
    }
  };

  const attachmentLinks = (): AttachmentCitationLink[] =>
    props.attachmentFilenames.map((filename) => ({
      filename,
      iconId: props.attachmentIconId?.(filename) ?? "",
      openable: isOpenable(filename),
    }));

  const markdownContent = () =>
    props.prepareUserMarkdownContent
      ? props.prepareUserMarkdownContent({
          textContent: textContent(),
          agentMention: props.agentMention,
          skillNames: new Set(skillByName().keys()),
          attachments: attachmentLinks(),
          sessionMentions: { chips: sessionMentions(), origins: props.appOwnOrigins ?? [] },
        })
      : textContent();

  const skillChip = (skillName: string, key: string): JSX.Element => (
    <View
      testID={part(key)}
      role="button"
      accessibilityLabel={skillName}
      tooltip={rowTooltip(`$${skillName}`)}
      class={INTERACTIVE_REFERENCE_CHIP_CLASS}
      style={{ direction: "ltr" }}
      onPress={() => openSkill(skillName)}
    >
      <Icon name="book-open" class="h-[0.9375rem] w-[0.9375rem] shrink-0" />
      <Text class={REFERENCE_CHIP_LABEL_CLASS}>{skillName}</Text>
    </View>
  );

  const plainNodes = (): InlineTextNode[] => {
    const text = textContent();
    const nodes: InlineTextNode[] = [];
    const pattern = props.skillTokenPattern;
    let cursor = 0;
    if (pattern) {
      pattern.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(text)) !== null) {
        const prefix = match[1] || "";
        const skillName = resolveKnownName(match[2] ?? "", (name) => skillByName().has(name));
        const slashIndex = match.index + prefix.length;
        if (!skillName) continue;
        if (match.index > cursor) nodes.push(text.slice(cursor, match.index));
        if (prefix) nodes.push(prefix);
        nodes.push(() => skillChip(skillName, `skill-${slashIndex}-${skillName}`));
        cursor = slashIndex + skillName.length + 1;
      }
    }
    if (cursor < text.length) nodes.push(text.slice(cursor));
    const withSkills = nodes.length > 0 ? nodes : [text];
    const mention = props.agentMention;
    if (!mention?.token || !text.includes(mention.token)) return withSkills;
    let used = false;
    return withSkills.flatMap<InlineTextNode>((node) => {
      if (used || !isText(node)) return node;
      const index = node.indexOf(mention.token);
      if (index === -1) return node;
      used = true;
      return [
        node.slice(0, index),
        () => <Text
          class="text-primary hover:underline"
          style={{ writingDirection: "ltr" }}
          onPress={() => void openUrl(buildAgentMentionUrl(mention.name))}
        >
          {mention.token}
        </Text>,
        node.slice(index + mention.token.length),
      ];
    });
  };

  const plainContent = () => {
    const nodes = plainNodes();
    const chips = props.attachmentFilenames.length === 0 && sessionMentions().size === 0 && referenceLinks().size === 0
      ? nodes
      : nodes.flatMap<InlineTextNode>((node, nodeIndex) =>
          !isText(node)
            ? node
            : withSessionMentionChips(node, sessionMentions(), `session-${nodeIndex}`).flatMap((run: InlineTextNode, runIndex: number) =>
                !isText(run)
                  ? run
                  : withReferenceLinkChips(run, referenceLinks(), `reference-${nodeIndex}-${runIndex}`).flatMap((piece: InlineTextNode, pieceIndex: number) =>
                      !isText(piece)
                        ? piece
                        : withAttachmentChips(piece, props.attachmentFilenames, `attachment-${nodeIndex}-${runIndex}-${pieceIndex}`, isOpenable),
                    ),
              ),
        );
    return withLineDirectionMarks(glueChipPunctuation(chips, "chip-glue"), "line-dir");
  };

  return () => {
    if (props.contextPayload) {
      return (
        <UserContextPart
          testID={props.testID}
          payload={props.contextPayload}
          attachmentFilenames={props.attachmentFilenames}
          collapsed={collapsed()}
          onExpand={props.onExpandMessage}
        />
      );
    }
    if (isInvisibleText(textContent()) && terminal().contexts.length === 0) return null;
    return (
      <View testID={props.testID} class="relative flex-col">
        <View
          testID={part("text")}
          class={cx("overflow-hidden", collapsible() && truncated() && !props.messageExpanded && "cursor-pointer")}
          style={collapsed() ? { maxHeight: scaled(LINE_HEIGHT) * 2 } : undefined}
          onPress={expand}
        >
          <View onLayout={({ bounds }) => measure(bounds.size.height)}>
            {renderingMode() === "markdown" ? (
              <SessionMentionChipsContext.Provider value={sessionMentions()}>
                <ReferenceLinkChipsContext.Provider value={referenceLinks()}>
                  <SimpleMarkdownRenderer
                    singleTilde={false}
                    content={markdownContent()}
                    disableLinkSafety
                    enableFileReferences={false}
                    literalText
                    guestLinks={props.guestLinks}
                  />
                </ReferenceLinkChipsContext.Provider>
              </SessionMentionChipsContext.Provider>
            ) : (
              <Text class={cx("font-sans text-start", BODY)} style={{ writingDirection: "auto" }}>
                {splitMarkedPlainTextLines(plainContent()).map((line, index) => {
                  const mark = line.find((node): node is LineDirectionMark => node instanceof LineDirectionMark);
                  const nodes = line.filter((node): node is InlineTextNode => !(node instanceof LineDirectionMark));
                  return <Text style={{ writingDirection: mark?.direction ?? "auto" }}>{index > 0 ? "\n" : ""}{nodes}</Text>;
                })}
              </Text>
            )}
          </View>
        </View>
        {terminal().contexts.length > 0 ? (
          <View testID={part("terminal")} class="mt-2 flex-col gap-1.5">
            {terminal().contexts.map((context, index) => (
              <Collapsible testID={part(`terminal-${index}`)} class="rounded-md bg-surface-subtle px-2 py-1.5">
                <CollapsibleTrigger class="text-xs text-muted-foreground">
                  <Text>{t("chat.message.terminalContext", { terminal: context.terminalLabel, start: context.startLine, end: context.endLine })}</Text>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <ScrollableOverlay outerClass="mt-2 max-h-48" disableHorizontal>
                    <Text class="font-mono text-xs text-surface-foreground">{context.text}</Text>
                  </ScrollableOverlay>
                </CollapsibleContent>
              </Collapsible>
            ))}
          </View>
        ) : null}
      </View>
    );
  };
}
