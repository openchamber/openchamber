import { PROVIDER_FALLBACK_ICON, providerSpriteName } from '@/components/sourceControl/providerIconSprite';
import { formatFileSize } from '@/lib/fileSize';
import { getIssueLinkKind, getRepositoryIssueLinkProvider, getTrackerItemLinkProvider } from '@/lib/messages/attachmentPreview';
import type { FilePart } from '@/lib/opencode/model';
import type { SourceControlProviderDescriptor } from '@/lib/source-control/providers/descriptor';
import { trackerPresentation } from '@/lib/trackers/presentation';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { useUIStore } from '@/stores/useUIStore';
import { attachmentDiagramPath, attachmentTileName, attachmentTilePopup } from '../../../messageAttachmentGrid';
import type { ShowToolPopup } from '../../../message/types';
import { el, iconElement, syncAttribute, syncChildren, syncText } from '../dom';
import type { NativeContext, NativeView } from '../types';
import { mountAssistantFileThumbnail } from './assistantFileThumbnail';

type Tile = { element: HTMLElement; update?(context: NativeContext): void; dispose?(): void };
const iconClass = 'text-muted-foreground h-4 w-4';
const svgNs = 'http://www.w3.org/2000/svg';
const fileSize = (file: FilePart) => 'size' in file && typeof file.size === 'number' ? file.size : undefined;

function sameAttachment(previous: FilePart, next: FilePart): boolean {
    return previous === next || (previous.url === next.url && previous.inlineImage === next.inlineImage && previous.mime === next.mime && previous.filename === next.filename
        && fileSize(previous) === fileSize(next) && attachmentDiagramPath(previous) === attachmentDiagramPath(next));
}

function providerIcon(descriptor: SourceControlProviderDescriptor | undefined) {
    const sprite = descriptor && providerSpriteName(descriptor, 'line');
    if (sprite || !descriptor?.icon.path) return iconElement(sprite || PROVIDER_FALLBACK_ICON, iconClass);
    const svg = document.createElementNS(svgNs, 'svg');
    svg.setAttribute('class', `remixicon ${iconClass}`);
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('xmlns', svgNs);
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(svgNs, 'path');
    path.setAttribute('d', descriptor.icon.path);
    path.setAttribute('fill', 'currentColor');
    svg.append(path);
    return svg;
}

function paragraph(className: string, text: string) {
    const node = el('p', className);
    node.textContent = text;
    return node;
}

function imageTile(file: FilePart, name: string, size: string, context: NativeContext): Tile {
    const element = el('div', 'relative aspect-video rounded-lg border border-edge-muted bg-muted/10 overflow-hidden group');
    const thumbnail = mountAssistantFileThumbnail(context.islands, file.url, name, file.inlineImage);
    const shade = el('div', 'absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity');
    const caption = el('div', 'absolute bottom-0 inset-s-0 inset-e-0 p-2 text-white opacity-0 group-hover:opacity-100 transition-opacity');
    caption.append(paragraph('text-xs font-medium truncate', name));
    if (size) caption.append(paragraph('text-xs opacity-80', size));
    element.append(thumbnail.host, shade, caption);
    return { element, dispose: thumbnail.dispose };
}

function fileTile(file: FilePart, readContext: () => NativeContext, showPopup: ShowToolPopup): Tile {
    const name = attachmentTileName(file);
    const size = formatFileSize(fileSize(file));
    const isImage = file.mime?.startsWith('image/');
    if (isImage && file.url) return imageTile(file, name, size, readContext());

    const issueKind = file.url ? getIssueLinkKind(file) : null;
    const diagramPath = issueKind ? undefined : attachmentDiagramPath(file);
    const button = el('button', `flex items-center gap-2 p-2 rounded-lg oc-tile oc-tile-hover text-start ${diagramPath ? 'cursor-pointer ' : ''}text-sm`, { type: 'button' });
    const caption = el('div', 'flex-1 min-w-0');
    caption.append(paragraph('font-medium truncate', name));
    const diagramLabel = diagramPath ? el('p', 'text-xs text-status-info') : undefined;
    if (diagramLabel) caption.append(diagramLabel);
    else if (size) caption.append(paragraph('text-xs text-muted-foreground', size));
    const label = size ? `${name} (${size})` : name;
    let update: Tile['update'];
    if (diagramLabel) {
        button.append(iconElement('file', 'text-muted-foreground shrink-0 h-4 w-4'), caption,
            iconElement('external-link', 'text-muted-foreground shrink-0 h-3.5 w-3.5'));
        update = (context) => {
            const description = context.i18n.t('chat.fileAttachment.openInDiagram');
            syncText(diagramLabel, description);
            syncAttribute(button, 'data-row-tooltip', description);
        };
    } else {
        const icon = el('div', 'flex-shrink-0');
        button.setAttribute('data-row-tooltip', label);
        button.append(icon, caption);
        if (issueKind === 'repository-issue') {
            const provider = getRepositoryIssueLinkProvider(file);
            let rendered: SourceControlProviderDescriptor | undefined;
            update = (context) => {
                const descriptor = context.assistant?.sourceControlDescriptorOf(provider);
                if (icon.firstChild && descriptor === rendered) return;
                rendered = descriptor;
                icon.replaceChildren(providerIcon(descriptor));
            };
        } else {
            const iconName = issueKind === 'tracker-item' ? trackerPresentation(getTrackerItemLinkProvider(file)).icon
                : issueKind === 'guest-issue' ? 'attachment-2'
                : issueKind ? 'git-pull-request'
                : isImage ? 'file-image' : file.mime?.includes('pdf') ? 'file-pdf' : 'file';
            icon.append(iconElement(iconName, iconClass));
        }
    }

    const open = (event: MouseEvent) => {
        if (issueKind) {
            readContext().assistant?.openAttachment({ kind: 'external', url: file.url }, event);
        } else if (diagramPath) {
            const directory = useDirectoryStore.getState().currentDirectory;
            if (directory) useUIStore.getState().openContextFile(directory, diagramPath);
        } else {
            const popup = attachmentTilePopup(file, name);
            if (popup) showPopup(popup, button);
        }
    };
    button.addEventListener('click', open);
    return { element: button, update, dispose: () => button.removeEventListener('click', open) };
}

export function createAssistantFiles(showPopup: ShowToolPopup, initialContext: NativeContext): NativeView<readonly FilePart[]> {
    const element = el('div', 'grid gap-2 grid-cols-1 sm:grid-cols-2');
    let tiles = new Map<string, { file: FilePart; tile: Tile }>();
    let renderedFiles: readonly FilePart[] = [];
    let context = initialContext;
    const readContext = () => context;
    return {
        element,
        update(files, nextContext) {
            const presentationChanged = context.i18n !== nextContext.i18n
                || context.assistant?.sourceControlDescriptorOf !== nextContext.assistant?.sourceControlDescriptorOf;
            context = nextContext;
            if (renderedFiles === files || (renderedFiles.length === files.length && renderedFiles.every((file, index) => file === files[index]))) {
                if (presentationChanged) for (const { tile } of tiles.values()) tile.update?.(context);
                return;
            }
            const next = new Map<string, { file: FilePart; tile: Tile }>();
            const children = [];
            for (const file of files) {
                const previous = tiles.get(file.id);
                const existing = previous && sameAttachment(previous.file, file) ? previous.tile : undefined;
                const tile = existing ?? fileTile(file, readContext, showPopup);
                if (!existing || presentationChanged) tile.update?.(context);
                next.set(file.id, { file, tile });
                children.push(tile.element);
            }
            for (const [id, { tile }] of tiles) if (next.get(id)?.tile !== tile) tile.dispose?.();
            syncChildren(element, children);
            renderedFiles = files;
            tiles = next;
        },
        dispose() {
            for (const { tile } of tiles.values()) tile.dispose?.();
            tiles.clear();
            renderedFiles = [];
            element.remove();
        },
    };
}
