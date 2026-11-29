import { buttonVariants } from '@/components/ui/button-variants';
import { cn } from '@/lib/utils';
import type { Metadata } from '@/lib/opencode/model';
import { getApplyPatchFileEntries } from '../../../message/parts/applyPatchFileEntries';
import { TOOL_ROW_DESCRIPTION_CLASS } from '../../../message/parts/toolRow/toolRowStyles';
import { el, syncAttribute, syncChildren } from '../dom';
import type { NativeContext } from '../types';
import { DESCRIPTION_COLOR, fileIcon, nativeTooltip, syncColor, textSpan, toolDiffCount } from './toolDom';

type PatchFile = ReturnType<typeof getApplyPatchFileEntries>[number];
type OpenPatch = (file: Metadata, element: HTMLElement, event: MouseEvent) => void;

function patchFile() {
    const span = el('span', cn('inline-flex min-w-0 max-w-full items-center gap-1', TOOL_ROW_DESCRIPTION_CLASS));
    syncColor(span, DESCRIPTION_COLOR);
    const button = el('button', cn(buttonVariants({
        variant: 'ghost',
        size: 'xs',
        className: cn(
            'min-w-0 max-w-full gap-1 normal-case font-normal tracking-normal',
            'text-[var(--tools-description)] hover:bg-transparent hover:text-foreground focus-visible:text-foreground',
            TOOL_ROW_DESCRIPTION_CLASS,
        ),
    })), { 'data-slot': 'button', 'data-size': 'xs', type: 'button' });
    const label = textSpan();
    const diff = toolDiffCount();
    const icon = fileIcon();
    const tooltip = nativeTooltip(button);
    let current: PatchFile;
    let openFile: OpenPatch;
    button.onclick = (event) => openFile(current.file, button, event);
    return {
        update(file: PatchFile, context: NativeContext, animate: boolean, open: OpenPatch) {
            current = file;
            openFile = open;
            const clickable = Boolean(context.toolRows?.runtime?.editor) && file.file.status !== 'deleted' && file.file.type !== 'delete';
            const actionLabel = `${context.i18n.t('chat.toolPart.openFileDiff')}: ${file.path}`;
            const showIcon = context.settings?.showToolFileIcons ?? true;
            if (showIcon) icon.update(file.path, context.toolRows?.themeVariant ?? 'dark');
            label.sync(file.name, cn('min-w-0 max-w-full truncate', TOOL_ROW_DESCRIPTION_CLASS), clickable ? undefined : DESCRIPTION_COLOR, clickable ? undefined : file.path, animate);
            const counts = file.added !== null || file.removed !== null ? diff(file.added ?? 0, file.removed ?? 0) : null;
            const node = clickable ? button : span;
            syncAttribute(button, 'aria-label', clickable ? actionLabel : undefined);
            tooltip.update(clickable ? actionLabel : undefined, context.islands);
            syncChildren(node, [...(showIcon ? [icon.node] : []), label.node, ...(counts ? [counts] : [])]);
            return node;
        },
        dispose: tooltip.dispose,
    };
}

export function patchFiles() {
    const rows = new Map<string, ReturnType<typeof patchFile>>();
    return {
        update(metadata: Metadata | undefined, context: NativeContext, animate: boolean, open: OpenPatch) {
            const allEntries = getApplyPatchFileEntries(metadata, context.directory ?? '');
            const entries = allEntries.length > 1 ? allEntries : [];
            const present = new Set(entries.map((entry) => entry.path));
            for (const [key, row] of rows) {
                if (present.has(key)) continue;
                row.dispose();
                rows.delete(key);
            }
            return entries.map((entry) => {
                let row = rows.get(entry.path);
                if (!row) {
                    row = patchFile();
                    rows.set(entry.path, row);
                }
                return row.update(entry, context, animate, open);
            });
        },
        dispose() {
            for (const row of rows.values()) row.dispose();
            rows.clear();
        },
    };
}
