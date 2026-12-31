import { expect, test } from 'bun:test';
import { openSessionInSidePanel } from '@/components/session/sessionSidePanel';
import { resolveEffectiveDirectory } from '@/hooks/useEffectiveDirectory';
import { getZoneView, resolveZoneActiveTab, zoneOfMode } from '@/lib/workspace/zones';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { openStaticToolFile } from './staticToolDetails';

test('a pinned chat opens its skill in the visible panel with the source workspace for file operations', () => {
    const ui = useUIStore.getState();
    const session = useSessionUIStore.getState();
    const visible = '/work/alpha';
    const source = '/nodes/a1b2c3d4e5f6/work/beta';
    const path = '/home/test/skills/notebook/SKILL.md';
    const targetPath = `/nodes/a1b2c3d4e5f6${path}`;
    try {
        useSessionUIStore.setState({ currentSessionId: 'ses_local', currentSessionDirectory: visible });
        openSessionInSidePanel('ses_remote', source, 'Remote');
        openStaticToolFile(source, null, null, path);
        const { contextPanelByDirectory, contextSurfaceZones } = useUIStore.getState();
        const zone = zoneOfMode(contextSurfaceZones, 'file');
        const panel = contextPanelByDirectory[visible];
        expect(resolveEffectiveDirectory()).toBe(visible);
        expect(getZoneView(panel, zone).isOpen).toBe(true);
        expect(resolveZoneActiveTab(panel, contextSurfaceZones, zone)).toMatchObject({
            mode: 'file', targetDirectory: source, targetPath,
        });
        expect(contextPanelByDirectory[source]).toBeUndefined();

        openStaticToolFile(source, null, null, path, 12);
        expect(useUIStore.getState().pendingFileNavigation).toEqual({ path: targetPath, line: 12, column: 1 });
        openStaticToolFile(source, null, null, '/nodes/fedcba654321/private/SKILL.md');
        expect(useUIStore.getState().contextPanelByDirectory[visible].tabs.filter(tab => tab.mode === 'file')).toHaveLength(1);
        expect(useUIStore.getState().pendingFileNavigation?.path).toBe(targetPath);
    } finally {
        useUIStore.setState(ui, true);
        useSessionUIStore.setState(session, true);
    }
});
