import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

import { onCardRoomChange } from '@/components/chat/lib/scroll/timelineScrollIntent';
import {
    publishActivityCardRoom,
    publishComposerInsets,
    publishFloatingPanelClearance,
    readRoomAddedForCard,
    registerComposerInsetReader,
    registerFloatingPanelClearanceReader,
    withdrawActivityCardRoom,
    withdrawComposerInsets,
    withdrawFloatingPanelClearance,
} from './composerInsetReaders';

const DOM_GLOBAL_NAMES = ['window', 'document', 'HTMLElement', 'CustomEvent'] as const;

describe('composer inset readers', () => {
    let win: Window;
    let restoreGlobals: () => void;
    let column: HTMLElement;
    let transcriptRow: HTMLElement;
    let spacer: HTMLElement;
    let band: HTMLElement;
    const releases: Array<() => void> = [];

    const register = (element: HTMLElement) => {
        const release = registerComposerInsetReader(element);
        if (release) releases.push(release);
    };
    const registerClearance = (element: HTMLElement) => {
        const release = registerFloatingPanelClearanceReader(element);
        if (release) releases.push(release);
    };

    beforeEach(() => {
        win = new Window();
        const previous = DOM_GLOBAL_NAMES.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
        const values = { window: win, document: win.document, HTMLElement: win.HTMLElement, CustomEvent: win.CustomEvent };
        for (const name of DOM_GLOBAL_NAMES) Object.defineProperty(globalThis, name, { value: values[name], configurable: true, writable: true });
        restoreGlobals = () => {
            for (const [name, descriptor] of previous) {
                if (descriptor) Object.defineProperty(globalThis, name, descriptor);
                else Reflect.deleteProperty(globalThis, name);
            }
        };
        column = document.createElement('div');
        transcriptRow = document.createElement('div');
        spacer = document.createElement('div');
        band = document.createElement('div');
        column.append(transcriptRow, spacer, band);
        document.body.append(column);
    });

    afterEach(() => {
        for (const release of releases.splice(0)) release();
        restoreGlobals();
        void win.happyDOM.close();
    });

    test('writes the insets onto the readers, never onto the column or the transcript', () => {
        register(spacer);
        register(band);

        publishComposerInsets(column, { inset: 118, tailInset: 198 });

        for (const reader of [spacer, band]) {
            expect(reader.style.getPropertyValue('--chat-composer-inset')).toBe('118px');
            expect(reader.style.getPropertyValue('--chat-composer-tail-inset')).toBe('198px');
        }
        expect(column.style.getPropertyValue('--chat-composer-inset')).toBe('');
        expect(column.style.getPropertyValue('--chat-composer-tail-inset')).toBe('');
        expect(transcriptRow.style.getPropertyValue('--chat-composer-inset')).toBe('');
    });

    test('a reader mounted after the column published takes its current values', () => {
        publishComposerInsets(column, { inset: 150, tailInset: 210 });
        register(spacer);

        expect(spacer.style.getPropertyValue('--chat-composer-tail-inset')).toBe('210px');
    });

    test('readers of another column are left alone', () => {
        const other = document.createElement('div');
        const otherSpacer = document.createElement('div');
        other.append(otherSpacer);
        document.body.append(other);
        register(spacer);
        register(otherSpacer);

        publishComposerInsets(column, { inset: 118, tailInset: 198 });

        expect(otherSpacer.style.getPropertyValue('--chat-composer-tail-inset')).toBe('');
    });

    test('withdrawing returns the readers to their CSS fallbacks', () => {
        register(spacer);
        publishComposerInsets(column, { inset: 118, tailInset: 198 });

        withdrawComposerInsets(column);

        expect(spacer.style.getPropertyValue('--chat-composer-inset')).toBe('');
        expect(spacer.style.getPropertyValue('--chat-composer-tail-inset')).toBe('');
    });

    test('a released reader is no longer written', () => {
        const release = registerComposerInsetReader(spacer);
        release?.();

        publishComposerInsets(column, { inset: 118, tailInset: 198 });

        expect(spacer.style.getPropertyValue('--chat-composer-tail-inset')).toBe('');
    });

    test('the floating panel clearance goes onto its readers, never onto the column or the transcript', () => {
        const overlay = document.createElement('div');
        column.append(overlay);
        register(spacer);
        registerClearance(overlay);

        publishFloatingPanelClearance(column, { clearance: 64, tailReserve: 64 });

        expect(spacer.style.getPropertyValue('--chat-floating-panel-clearance')).toBe('64px');
        expect(overlay.style.getPropertyValue('--chat-floating-panel-clearance')).toBe('64px');
        expect(column.style.getPropertyValue('--chat-floating-panel-clearance')).toBe('');
        expect(transcriptRow.style.getPropertyValue('--chat-floating-panel-clearance')).toBe('');
        // A clearance-only reader does not take the composer insets.
        publishComposerInsets(column, { inset: 118, tailInset: 198 });
        expect(overlay.style.getPropertyValue('--chat-composer-inset')).toBe('');
    });

    test('a held reserve reaches the tail spacer while the overlays follow the real clearance', () => {
        const overlay = document.createElement('div');
        column.append(overlay);
        register(spacer);
        registerClearance(overlay);

        publishFloatingPanelClearance(column, { clearance: 44, tailReserve: 296 });

        expect(spacer.style.getPropertyValue('--chat-floating-panel-reserve')).toBe('296px');
        expect(overlay.style.getPropertyValue('--chat-floating-panel-clearance')).toBe('44px');

        withdrawFloatingPanelClearance(column);
        expect(spacer.style.getPropertyValue('--chat-floating-panel-reserve')).toBe('');
    });

    test('a clearance reader mounted while a panel is docked takes its clearance', () => {
        publishFloatingPanelClearance(column, { clearance: 52, tailReserve: 52 });
        const overlay = document.createElement('div');
        column.append(overlay);
        registerClearance(overlay);

        expect(overlay.style.getPropertyValue('--chat-floating-panel-clearance')).toBe('52px');
    });

    test('the clearance and the insets publish and withdraw independently', () => {
        register(spacer);
        publishComposerInsets(column, { inset: 118, tailInset: 198 });
        publishFloatingPanelClearance(column, { clearance: 64, tailReserve: 64 });

        withdrawFloatingPanelClearance(column);

        expect(spacer.style.getPropertyValue('--chat-floating-panel-clearance')).toBe('');
        expect(spacer.style.getPropertyValue('--chat-composer-tail-inset')).toBe('198px');

        publishFloatingPanelClearance(column, { clearance: 40, tailReserve: 40 });
        withdrawComposerInsets(column);

        expect(spacer.style.getPropertyValue('--chat-floating-panel-clearance')).toBe('40px');
        expect(spacer.style.getPropertyValue('--chat-composer-tail-inset')).toBe('');
    });

    test('a reader registered twice keeps following until both let go', () => {
        const first = registerComposerInsetReader(spacer);
        const second = registerComposerInsetReader(spacer);
        first?.();
        publishComposerInsets(column, { inset: 145, tailInset: 225 });
        expect(spacer.style.getPropertyValue('--chat-composer-tail-inset')).toBe('225px');
        second?.();
        publishComposerInsets(column, { inset: 112, tailInset: 192 });
        expect(spacer.style.getPropertyValue('--chat-composer-tail-inset')).toBe('225px');
    });

    test('a card that closes and opens again in the same task keeps its room throughout', async () => {
        const closing = () => {};
        const reopened = () => {};
        register(spacer);
        publishActivityCardRoom(column, closing, 420);

        withdrawActivityCardRoom(column, closing);
        expect(spacer.style.getPropertyValue('--chat-activity-card-room')).toBe('420px');

        publishActivityCardRoom(column, reopened, 460);
        await Promise.resolve();
        expect(spacer.style.getPropertyValue('--chat-activity-card-room')).toBe('460px');
    });

    test('a card replaced by a newer one takes no room away when it withdraws', async () => {
        const older = () => {};
        const newer = () => {};
        register(spacer);
        publishActivityCardRoom(column, older, 420);
        publishActivityCardRoom(column, newer, 300);

        withdrawActivityCardRoom(column, older);
        await Promise.resolve();

        expect(spacer.style.getPropertyValue('--chat-activity-card-room')).toBe('300px');
    });

    test('a closed card gives its room back on every reader of its column only', async () => {
        const other = document.createElement('div');
        const otherSpacer = document.createElement('div');
        other.append(otherSpacer);
        document.body.append(other);
        const publisher = () => {};
        register(spacer);
        register(band);
        register(otherSpacer);
        publishActivityCardRoom(column, publisher, 420);
        publishActivityCardRoom(other, () => {}, 380);

        withdrawActivityCardRoom(column, publisher);
        await Promise.resolve();

        expect(spacer.style.getPropertyValue('--chat-activity-card-room')).toBe('');
        expect(band.style.getPropertyValue('--chat-activity-card-room')).toBe('');
        expect(otherSpacer.style.getPropertyValue('--chat-activity-card-room')).toBe('380px');
    });

    test('the chat around a reader learns how the room changes before it does', async () => {
        const seen: Array<[number, number, string]> = [];
        const publisher = () => {};
        register(spacer);
        const stop = onCardRoomChange(column, ({ from, to }) => seen.push([from, to, spacer.style.getPropertyValue('--chat-activity-card-room')]));
        publishActivityCardRoom(column, publisher, 420);
        publishActivityCardRoom(column, publisher, 420);
        publishActivityCardRoom(column, publisher, 300);
        withdrawActivityCardRoom(column, publisher);
        await Promise.resolve();
        stop();
        publishActivityCardRoom(column, publisher, 200);

        expect(seen).toEqual([[0, 420, ''], [420, 300, '420px'], [300, 0, '300px']]);
    });

    test('a released reader no longer takes the room of the card', () => {
        const release = registerComposerInsetReader(spacer);
        release?.();

        publishActivityCardRoom(column, () => {}, 420);

        expect(spacer.style.getPropertyValue('--chat-activity-card-room')).toBe('');
    });

    test('the room added for the card is what it needs beyond the tail inset', () => {
        publishComposerInsets(column, { inset: 118, tailInset: 198 });

        publishActivityCardRoom(column, () => {}, 420);
        expect(readRoomAddedForCard(column)).toBe(222);

        publishActivityCardRoom(column, () => {}, 150);
        expect(readRoomAddedForCard(column)).toBe(0);
    });

    test('no room is added without a column, a card or the insets', () => {
        expect(readRoomAddedForCard(null)).toBe(0);

        publishComposerInsets(column, { inset: 118, tailInset: 198 });
        expect(readRoomAddedForCard(column)).toBe(0);

        withdrawComposerInsets(column);
        publishActivityCardRoom(column, () => {}, 420);
        expect(readRoomAddedForCard(column)).toBe(0);
    });
});
