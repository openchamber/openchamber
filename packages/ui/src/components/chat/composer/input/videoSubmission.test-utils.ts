import { spyOn } from 'bun:test';
import { opencodeClient } from '@/lib/opencode/client';
import type { AttachedFile } from '@/stores/types/sessionTypes';
import { useConfigStore } from '@/stores/useConfigStore';
import { useInputStore } from '@/sync/input-store';

export function heldVideoFixture(attachmentDraftKey: string | null = null, names = ['clip.mp4']) {
    const config = useConfigStore.getState();
    const input = useInputStore.getState();
    const { FileReader } = globalThis;
    class Reader {
        result = '';
        onload?: () => void;
        async readAsDataURL(file: File) {
            this.result = `data:${file.type};base64,${Buffer.from(await file.arrayBuffer()).toString('base64')}`;
            this.onload?.();
        }
    }
    Object.assign(globalThis, { FileReader: Reader });
    const write = spyOn(opencodeClient, 'writeOpenCodeTempFiles').mockImplementation(async (_, files) =>
        files.map(({ filename }) => ({ filename, path: `/repo/${filename}` })));
    const clips: AttachedFile[] = names.map((filename) => ({
        filename, id: filename, file: new File(['clip'], filename, { type: 'video/mp4' }),
        source: 'local', mimeType: 'video/mp4', size: 4, dataUrl: '', saveOnSend: true,
    }));
    useInputStore.setState({ attachmentDraftKey, attachedFiles: clips });
    return {
        write, clips,
        restore() {
            write.mockRestore();
            Object.assign(globalThis, { FileReader });
            useConfigStore.setState(config, true);
            useInputStore.setState(input, true);
        },
    };
}
