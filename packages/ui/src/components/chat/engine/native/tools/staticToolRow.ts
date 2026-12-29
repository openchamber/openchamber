import type { TurnActivityRecord } from '../../../lib/turns/types';
import { isSkillTool } from '@/lib/opencode/tools';
import { getRelativeFilePath } from '@/lib/path-utils';
import { isImageFile, getToolMetadata } from '@/lib/toolHelpers';
import { TOOL_LINK_ICON_CLASS, linkIcon, mountLinkIcon } from '../../../markdown/linkIcon';
import { openSkillSettings } from '@/components/sections/skills/openSkillSettings';
import { isSkillFilePath } from '../../../work-status/loadedSkills';
import {
    getToolFilePath, getToolReadOffset, getToolShortDescription, getToolSkillMetadata,
    isActivityRunning, openStaticToolFile, openStaticToolImage, resolveSkillFilePath,
} from '../../../message/parts/staticToolDetails';
import { TOOL_ICON_ACTION_CLASS, TOOL_LINK_CLASS, TOOL_ROW_DESCRIPTION_CLASS, TOOL_ROW_TITLE_CLASS } from '../../../message/parts/toolRow/toolRowStyles';
import { chatExternalLinkHref } from '../../../message/parts/chatExternalLinkHref';
import { el, iconElement, syncAttribute, syncChildren, syncText } from '../dom';
import type { NativeContext, NativeView } from '../types';
import {
    busyTitle, DESCRIPTION_COLOR, fileIcon, ICON_COLOR,
    syncColor, textSpan, TOOL_COLOR, toolIcon, toolPath,
} from './toolDom';

export interface StaticToolRowInput {
    toolName: string;
    activities: readonly TurnActivityRecord[];
    animateTailText: boolean;
}

const textClass = `min-w-0 flex-1 truncate whitespace-nowrap ${TOOL_ROW_DESCRIPTION_CLASS}`;

type ReadEntry = { path: string; displayPath: string; offset?: number };

function stopClick(event: MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
}

function readEntry() {
    const button = el('button', `inline-flex !min-h-0 items-center justify-start gap-1 min-w-0 flex-1 text-start ${TOOL_LINK_CLASS} ${TOOL_ROW_DESCRIPTION_CLASS}`, { type: 'button' });
    const imageButton = el('button', TOOL_ICON_ACTION_CLASS, { type: 'button' });
    imageButton.append(iconElement('fullscreen', 'h-3 w-3'));
    syncColor(button, DESCRIPTION_COLOR);
    const icon = fileIcon();
    const label = toolPath({
        singleClassName: textClass,
        className: `min-w-0 inline-flex max-w-full flex-1 items-baseline overflow-hidden ${TOOL_ROW_DESCRIPTION_CLASS}`,
        nested: false,
    });
    let current: ReadEntry;
    let context: NativeContext;
    button.onclick = (event) => {
        stopClick(event);
        void openStaticToolFile(context.directory ?? '', context.toolRows?.runtime ?? null, context.toolRows?.mobileActions ?? null, current.path, current.offset);
    };
    imageButton.onclick = (event) => {
        stopClick(event);
        openStaticToolImage(context.directory ?? '', current.path);
    };
    return {
        update(entry: ReadEntry, nextContext: NativeContext, animate: boolean) {
            current = entry;
            context = nextContext;
            const showIcon = context.settings?.showToolFileIcons ?? true;
            const canOpenImage = !context.toolRows?.runtime?.editor && !context.toolRows?.mobileActions && !context.device.isMobile && isImageFile(current.path);
            syncAttribute(button, 'title', entry.offset ? `${entry.displayPath}:${entry.offset}` : entry.displayPath);
            if (showIcon) icon.update(entry.path, context.toolRows?.themeVariant ?? 'dark');
            syncChildren(button, [...(showIcon ? [icon.node] : []), label(entry.displayPath, animate)]);
            const { t } = context.i18n;
            syncAttribute(imageButton, 'data-row-tooltip', canOpenImage ? t('contextTooltips.chat.openImage') : undefined);
            if (!canOpenImage) return [button];
            syncAttribute(imageButton, 'aria-label', t('chat.toolPart.openImageExpanded'));
            return [imageButton, button];
        },
    };
}

function searchEntry() {
    const node = el('span', 'inline-flex min-w-0 flex-1');
    const label = textSpan();
    node.append(label.node);
    return (description: string, animate: boolean) => {
        label.sync(`"${description}"`, textClass, TOOL_COLOR, description, animate);
        return node;
    };
}

function fetchEntry() {
    const node = el('a', `min-w-0 flex-1 inline-flex items-center gap-1.5 underline decoration-[color:var(--tools-description)] underline-offset-2 hover:decoration-[color:var(--tools-title)] truncate whitespace-nowrap ${TOOL_ROW_DESCRIPTION_CLASS}`, { target: '_blank', rel: 'noopener noreferrer' });
    const label = el('span', 'min-w-0 truncate');
    const text = document.createTextNode('');
    const favicon = el('span', TOOL_LINK_ICON_CLASS);
    let cleanup: (() => void) | undefined;
    label.append(text);
    syncColor(node, TOOL_COLOR);
    let href: string | undefined;
    let open: ((url: string) => void) | undefined;
    node.onclick = (event) => {
        if (!href || !open || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
        stopClick(event);
        open(href);
    };
    const update = (url: string, context: NativeContext) => {
        open = context.toolRows?.openChatLink;
        if (url !== href) {
            href = url;
            cleanup?.();
            const icon = linkIcon(url);
            cleanup = icon ? mountLinkIcon(favicon, icon) : undefined;
            syncAttribute(node, 'href', chatExternalLinkHref(url));
            syncAttribute(node, 'title', url);
            syncText(text, url);
            syncChildren(node, icon ? [favicon, label] : [label]);
        }
        return node;
    };
    return { update, dispose: () => cleanup?.() };
}

function skillEntry() {
    const node = el('button', `!min-h-0 min-w-0 flex-1 truncate whitespace-nowrap text-start ${TOOL_LINK_CLASS} ${TOOL_ROW_DESCRIPTION_CLASS}`, { type: 'button' });
    const text = document.createTextNode('');
    node.append(text);
    syncColor(node, TOOL_COLOR);
    let current: { name: string; path: string };
    let context: NativeContext;
    node.onclick = (event) => {
        stopClick(event);
        if (current.path) void openStaticToolFile(context.directory ?? '', context.toolRows?.runtime ?? null, context.toolRows?.mobileActions ?? null, current.path);
        else openSkillSettings(current.name, context.directory);
    };
    return (entry: typeof current, nextContext: NativeContext) => {
        current = entry;
        context = nextContext;
        syncAttribute(node, 'title', entry.path);
        syncText(text, entry.name);
        return node;
    };
}

export function createStaticToolRow(input: StaticToolRowInput, context: NativeContext): NativeView<StaticToolRowInput> {
    const element = el('div', 'oc-static-tool-row flex w-full items-center gap-x-1.5 pe-2 ps-px py-1.5 sm:py-1 rounded-xl min-w-0');
    const iconContainer = el('div', 'inline-flex h-5 items-center flex-shrink-0');
    const title = el('span');
    const titleText = document.createTextNode('');
    title.append(titleText);
    syncColor(iconContainer, ICON_COLOR);
    const icon = toolIcon(iconContainer);
    const busy = busyTitle(title);
    const fallback = textSpan();
    const readRows = new Map<string, ReturnType<typeof readEntry>>();
    const searchRows: ReturnType<typeof searchEntry>[] = [];
    const fetchRows: ReturnType<typeof fetchEntry>[] = [];
    const skillRows: ReturnType<typeof skillEntry>[] = [];

    const update = ({ toolName, activities, animateTailText: animate }: StaticToolRowInput, next: NativeContext) => {
        const firstPart = activities[0]?.part;
        const presentation = firstPart?.type === 'tool' ? next.toolRows?.resolvePresentation(firstPart.tool) ?? null : null;
        const displayName = presentation?.name ?? getToolMetadata(toolName).displayName;
        const accent = activities.length === 1 && firstPart?.type === 'tool' ? next.toolRows?.resolveAccent?.(firstPart) : undefined;
        syncColor(title, accent ?? DESCRIPTION_COLOR);
        icon.update(toolName, presentation, next.islands);
        const running = activities.filter(isActivityRunning);
        const awaiting = next.toolRows?.callsAwaitingPermission;
        const held = running.length > 0 && running.every(({ part }) => part.type === 'tool' && awaiting?.has(part.callID));
        busy.update(running.length > 0, `${TOOL_ROW_TITLE_CLASS} inline-flex items-center flex-shrink-0`, 1000, next.toolRows?.clockPaused || held);
        syncAttribute(title, 'title', displayName);
        syncText(titleText, displayName);
        const kind = toolName.toLowerCase();
        const children: Node[] = [iconContainer, title];
        const seen = new Set<string>();
        if (kind === 'read') {
            for (const activity of activities) {
                const path = getToolFilePath(activity);
                if (!path || seen.has(path)) continue;
                const displayPath = getRelativeFilePath(path, next.directory ?? '');
                if (!displayPath) continue;
                seen.add(path);
                let row = readRows.get(path);
                if (!row) {
                    row = readEntry();
                    readRows.set(path, row);
                }
                children.push(...row.update({ path, displayPath, offset: getToolReadOffset(activity) }, next, animate));
            }
        } else if (isSkillTool(kind)) {
            const seen = new Map<string, Set<string>>();
            let index = 0;
            for (const activity of activities) {
                const metadata = getToolSkillMetadata(activity);
                const name = metadata.name ?? getToolShortDescription(activity);
                if (!name) continue;
                const skill = next.toolRows?.skillsByName.get(name);
                const rawPath = skill?.path || metadata.directory;
                const path = rawPath && isSkillFilePath(rawPath) ? resolveSkillFilePath(rawPath) : '';
                const paths = seen.get(name) ?? new Set<string>();
                if ((!path && !skill) || paths.has(path)) continue;
                paths.add(path);
                seen.set(name, paths);
                const row = skillRows[index] ??= skillEntry();
                index++;
                children.push(row({ name, path }, next));
            }
        } else {
            const descriptions = [...new Set(activities.map(getToolShortDescription).filter((value): value is string => Boolean(value)))];
            if (['grep', 'search', 'find', 'ripgrep', 'glob'].includes(kind)) {
                descriptions.forEach((description, index) => {
                    const row = searchRows[index] ??= searchEntry();
                    children.push(row(description, animate));
                });
            } else if (['webfetch', 'fetch', 'curl', 'wget'].includes(kind)) {
                descriptions.forEach((url, index) => {
                    const row = fetchRows[index] ??= fetchEntry();
                    children.push(row.update(url, next));
                });
            } else if (descriptions.length) {
                fallback.sync(descriptions.join(' '), textClass, TOOL_COLOR, undefined, animate);
                children.push(fallback.node);
            }
        }
        for (const path of readRows.keys()) {
            if (seen.has(path)) continue;
            readRows.delete(path);
        }
        syncChildren(element, children);
    };
    update(input, context);
    return {
        element,
        update,
        dispose() {
            readRows.clear();
            for (const row of fetchRows) row.dispose();
            busy.dispose();
            icon.dispose();
        },
    };
}
