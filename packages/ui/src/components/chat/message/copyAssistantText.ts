import { copyMarkdownToClipboard } from '@/lib/clipboard';
import { useUIStore } from '@/stores/useUIStore';

export const copyAssistantText = async (text: string) => {
    const { renderMarkdownForExport } = await import('../markdown/renderMarkdownForExport');
    const root = await renderMarkdownForExport(text, { purpose: 'copy' });
    const plainText = useUIStore.getState().copyMessagesAsPlainText
        ? (await import('../markdown/selectionMarkdown')).serializeRenderedMarkdown(root, 'plain')
        : undefined;
    return copyMarkdownToClipboard(text, root.innerHTML, { plainText });
};
