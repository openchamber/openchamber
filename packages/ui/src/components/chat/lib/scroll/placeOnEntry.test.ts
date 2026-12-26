import { describe, expect, test } from 'bun:test';
import type { ViewportAnchorAlignment } from './messageViewportAnchor';
import { alignOnEntry } from './placeOnEntry';

const anchor = { messageId: 'msg_1', offsetTop: 0 };

const entry = ({ distance, unbuilt }: { distance: number; unbuilt: number[] }) => {
    let away = distance;
    const alignViewportAnchor = (): ViewportAnchorAlignment => {
        if (away === 0) return 'aligned';
        away = 0;
        return 'moved';
    };
    const buildInView = () => {
        const growth = unbuilt.shift();
        if (growth === undefined) return false;
        away += growth;
        return true;
    };
    return { list: { buildInView }, handle: { alignViewportAnchor }, away: () => away };
};

describe('a chat opened at a message', () => {
    test('stands on the message before the first frame, although the rows around it grow when built', () => {
        const chat = entry({ distance: 400, unbuilt: [120, 60] });
        expect(alignOnEntry(anchor, chat.list, chat.handle)).toBe('aligned');
        expect(chat.away()).toBe(0);
    });

    test('says so when the message is not loaded, and builds nothing', () => {
        const chat = entry({ distance: 0, unbuilt: [120] });
        expect(alignOnEntry(anchor, chat.list, { alignViewportAnchor: () => 'missing' })).toBe('missing');
        expect(chat.away()).toBe(0);
    });
});
