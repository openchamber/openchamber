import type { Root, RootContent } from 'mdast';
import remarkParse from 'remark-parse';
import { defaultRemarkPlugins } from 'streamdown';
import { unified } from 'unified';
import type { AgentMention } from '@/lib/opencode/model';
import { agentMentionRanges } from '@/lib/messages/agentMentions';
import { applyHardLineBreaks, mapNonFencedSegments } from '../../markdown/hardLineBreaks';
import { markdownMath, remarkLiteralText } from '../../markdown/streamdownPlugins';
import {
    CHIP_TRAILING_PUNCTUATION,
    buildAgentHref,
    buildAttachmentHref,
    buildSkillHref,
    type AttachmentCitationLink,
} from '@/lib/messages/inlineMessageLinks';
import { findSessionLinks, sessionLinkKey } from '@/lib/sessionLinks';
import { findAttachmentCitationRanges } from '../../attachmentCitations';
import { resolveKnownName } from '../../composer/language/prefixTokens';
import type { SessionMentionChips } from './sessionMentionChips';

export const SKILL_TOKEN_PATTERN = /(^|\s)[$/¥￥＄]([A-Za-z0-9][A-Za-z0-9_-]*:[A-Za-z0-9][A-Za-z0-9_-]*(?:\.[A-Za-z0-9][A-Za-z0-9_-]*)*|[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?)/g;

const escapeMarkdownLinkText = (text: string): string => text.replace(/[\\`*_~[\]]/g, '\\$&');

const joinTrailing = (text: string, at: number): string => (CHIP_TRAILING_PUNCTUATION.test(text.slice(at, at + 8)) ? '\u2060' : '');

const withAttachmentCitations = (
    segment: string,
    attachments: ReadonlyArray<AttachmentCitationLink>,
): string => {
    if (attachments.length === 0) return segment;
    const byName = new Map(attachments.map((attachment) => [attachment.filename.trim().toLowerCase(), attachment]));
    let output = '';
    let cursor = 0;
    for (const range of findAttachmentCitationRanges(segment, [...byName.keys()])) {
        const attachment = byName.get(segment.slice(range.start + 1, range.end - 1).trim().toLowerCase());
        if (!attachment) continue;
        output += segment.slice(cursor, range.start);
        output += `[${escapeMarkdownLinkText(attachment.filename)}](${buildAttachmentHref(attachment)})${joinTrailing(segment, range.end)}`;
        cursor = range.end;
    }
    return output + segment.slice(cursor);
};

const withSessionMentionLinks = (
    segment: string,
    mentions: { chips: SessionMentionChips; origins: readonly string[] } | undefined,
    escapeRest: (text: string) => string,
): string => {
    if (!mentions || mentions.chips.size === 0) return escapeRest(segment);
    const codeSpans = [...segment.matchAll(/(`+)[\s\S]*?\1/g)].map((match) => [match.index, match.index + match[0].length]);
    let output = '';
    let cursor = 0;
    for (const range of findSessionLinks(segment, mentions.origins)) {
        const chip = mentions.chips.get(sessionLinkKey(range.target));
        if (!chip) continue;
        if (segment.slice(Math.max(0, range.start - 2), range.start) === '](' || segment[range.start - 1] === '<') continue;
        if (codeSpans.some(([start, end]) => range.start >= start && range.start < end)) continue;
        output += escapeRest(segment.slice(cursor, range.start));
        const destination = range.link.replace(/[\\<>]/g, (char) => encodeURIComponent(char));
        output += `[${escapeMarkdownLinkText(chip.label)}](<${destination}>)${joinTrailing(segment, range.end)}`;
        cursor = range.end;
    }
    return output + escapeRest(segment.slice(cursor));
};

const LONE_LIST_MARKER_PATTERN = /^\s*([+*-])\s*$/;

const literalSourceParser = unified().use(remarkParse).use(remarkLiteralText).use([defaultRemarkPlugins.gfm, markdownMath.remarkPlugin]);
const CODE_SOURCE_NODES: ReadonlySet<string> = new Set(['code', 'inlineCode']);
const LITERAL_SOURCE_NODES: ReadonlySet<string> = new Set(['code', 'inlineCode', 'math', 'inlineMath', 'image', 'definition']);

export const literalSourceRanges = (markdown: string, kind: 'literal' | 'code' | 'links' = 'literal'): Array<[number, number]> => {
    const ranges: Array<[number, number]> = [];
    const nodes = kind === 'code' ? CODE_SOURCE_NODES : LITERAL_SOURCE_NODES;
    const walk = (node: Root | RootContent): void => {
        const start = node.position?.start.offset;
        const end = node.position?.end.offset;
        if (start === undefined || end === undefined) return;
        if (nodes.has(node.type) || (kind === 'links' && (node.type === 'link' || node.type === 'linkReference')) || (kind === 'literal' && node.type === 'link' && markdown[start] !== '[')) {
            ranges.push([start, end]);
            return;
        }
        if ('children' in node) node.children.forEach(walk);
        if (kind === 'literal' && node.type === 'link') ranges.push([node.children.at(-1)?.position?.end.offset ?? start + 1, end]);
    };
    walk(literalSourceParser.parse(markdown));
    return ranges;
};

export const userMarkdownCodeRanges = (text: string): Array<[number, number]> => literalSourceRanges(text, 'code');

const doubleBackslashRuns = (text: string): string => text.replace(/\\+(?=[.?])/g, (run) => run + run);

// external: https://spec.commonmark.org/0.31.2/#backslash-escapes Double prose backslashes only before dot and question mark; preserve code, math and intentional escapes.
const escapeBackslashesBeforePunctuation = (text: string): string => {
    if (!/\\[.?]/.test(text)) return text;
    let output = '';
    let cursor = 0;
    for (const [start, end] of literalSourceRanges(text)) {
        output += doubleBackslashRuns(text.slice(cursor, start)) + text.slice(start, end);
        cursor = end;
    }
    return output + doubleBackslashRuns(text.slice(cursor));
};

const withAgentLinks = (text: string, agents?: AgentMention[]): string => {
    const mentions = agentMentionRanges(text, agents);
    if (!mentions.length) return text;
    const protectedRanges = literalSourceRanges(text, 'links');
    let next = 0;
    let cursor = 0;
    let output = '';
    for (const { start, end, token, name } of mentions) {
        while (next < protectedRanges.length && protectedRanges[next][1] <= start) next++;
        if (next < protectedRanges.length && protectedRanges[next][0] < end) continue;
        output += text.slice(cursor, start) + `[${escapeMarkdownLinkText(token)}](<${buildAgentHref(name)}>)`;
        cursor = end;
    }
    return output + text.slice(cursor);
};

export const prepareUserMarkdownContent = ({
    textContent,
    agentMentions,
    skillNames,
    attachments = [],
    sessionMentions,
}: {
    textContent: string;
    agentMentions?: AgentMention[];
    skillNames: ReadonlySet<string>;
    attachments?: ReadonlyArray<AttachmentCitationLink>;
    sessionMentions?: { chips: SessionMentionChips; origins: readonly string[] };
}): string => {
    const loneListMarker = LONE_LIST_MARKER_PATTERN.exec(textContent);
    if (loneListMarker) return `\\${loneListMarker[1]}`;

    const linked = withAgentLinks(textContent, agentMentions);
    let content = mapNonFencedSegments(escapeBackslashesBeforePunctuation(linked), (segment) => withSessionMentionLinks(
        segment,
        sessionMentions,
        (rest) => withAttachmentCitations(rest, attachments),
    ));

    content = content.replace(SKILL_TOKEN_PATTERN, (match, prefix: string, scanned: string, offset: number, whole: string) => {
        const skillName = resolveKnownName(scanned, (name) => skillNames.has(name));
        if (!skillName) return match;
        const rest = scanned.slice(skillName.length);
        const trailing = rest ? joinTrailing(rest, 0) + rest : joinTrailing(whole, offset + match.length);
        return `${prefix}[/${skillName}](${buildSkillHref(skillName)})${trailing}`;
    });

    return applyHardLineBreaks(content);
};
