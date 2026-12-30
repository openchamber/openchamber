import { afterAll, afterEach, beforeEach, describe, expect, jest, test } from 'bun:test';
import { installDom } from '@/components/chat/engine/native/testing/dom';
import type { ActivityRowPlan } from './activityRowPlan';

const dom = installDom();
const { createActivityRow, selectModelInCard } = await import('./activityRow');

const OPUS = { model: 'Opus', providerId: 'anthropic', retrying: false };
const box = (tag: string, width: number, height = 0) => {
    const node = document.createElement(tag);
    Object.defineProperty(node, 'clientWidth', { value: width });
    Object.defineProperty(node, 'clientHeight', { value: height });
    node.getBoundingClientRect = () => new DOMRect(0, 0, width, height);
    return node;
};

const setUp = ({ width = 416, words = 300, icon = 30 } = {}) => {
    const row = createActivityRow();
    const drawn: { plan: ActivityRowPlan; room: number }[] = [];
    const ruler = box('span', width);
    ruler.style.columnGap = '8px';
    ruler.append(box('span', 206), box('span', 300));
    document.body.append(ruler);
    row.attachRuler(ruler);
    const detachPill = row.attachPill({
        node: box('div', width, 38),
        measure: () => ({ words, icons: [icon, icon], end: 26, more: 16 }),
        draw: (plan, room) => {
            drawn.push({ plan, room });
            return { widthPx: plan.pillWidth };
        },
    });
    row.fit();
    return {
        row, detachPill,
        view: () => row.view.getState(),
        words: () => drawn.at(-1)?.plan.words,
        pillRoom: () => drawn.at(-1)?.room,
    };
};

beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => {
    jest.useRealTimers();
    document.body.replaceChildren();
});
afterAll(() => dom.restore());

describe('the words of the pill', () => {
    test('return one second after the turn settles', () => {
        const { row, words } = setUp();
        expect(words()).toBe(true);
        row.setStatus('a', OPUS);
        expect(words()).toBe(false);
        row.setStatus('a', null);
        jest.advanceTimersByTime(600);
        row.setStatus('a', null);
        jest.advanceTimersByTime(399);
        expect(words()).toBe(false);
        jest.advanceTimersByTime(1);
        expect(words()).toBe(true);
    });

    test('stay away between two steps of a turn', () => {
        const { row, words } = setUp();
        row.setStatus('a', OPUS);
        row.setStatus('a', null);
        jest.advanceTimersByTime(900);
        row.setStatus('a', OPUS);
        jest.advanceTimersByTime(5_000);
        expect(words()).toBe(false);
    });

    test('return at once with a session that does not work, or when the status leaves the page', () => {
        const { row, words } = setUp();
        row.setStatus('a', OPUS);
        row.setStatus('b', null);
        expect(words()).toBe(true);
        row.setStatus('b', OPUS);
        expect(words()).toBe(false);
        row.clearStatus();
        expect(words()).toBe(true);
    });
});

describe('a model the status dropped', () => {
    const dropped = () => {
        const result = setUp();
        result.row.setStatus('a', OPUS);
        expect(result.view().namesModel).toBe(true);
        result.row.dropModel();
        expect(result.view().namesModel).toBe(false);
        return result;
    };

    test('stays off through later steps, retries, a missing model and a new layout', () => {
        const { row, view } = dropped();
        row.setStatus('a', { ...OPUS, retrying: true });
        row.setStatus('a', { ...OPUS, model: null });
        row.setStatus('a', null);
        jest.advanceTimersByTime(900);
        row.setStatus('a', OPUS);
        row.fit();
        expect(view().namesModel).toBe(false);
        expect(selectModelInCard(view())?.model).toBe('Opus');
    });

    test('comes back with the next turn', () => {
        const { row, view } = dropped();
        row.setStatus('a', null);
        jest.advanceTimersByTime(1_000);
        row.setStatus('a', OPUS);
        expect(view().namesModel).toBe(true);
    });

    test('comes back with another session', () => {
        const { row, view } = dropped();
        row.setStatus('b', OPUS);
        expect(view().namesModel).toBe(true);
    });

    test('comes back with another model', () => {
        const { row, view } = dropped();
        row.setStatus('a', { ...OPUS, model: 'GPT' });
        expect(view().namesModel).toBe(true);
    });
});

test('the card names the model while the status does not, and during a retry', () => {
    const wide = setUp();
    expect(selectModelInCard(wide.view())).toBeNull();
    wide.row.setStatus('a', OPUS);
    expect(selectModelInCard(wide.view())).toBeNull();
    wide.row.setStatus('a', { ...OPUS, retrying: true });
    expect(selectModelInCard(wide.view())).toMatchObject({ model: 'Opus', providerId: 'anthropic' });

    const narrow = setUp({ width: 336 });
    narrow.row.setStatus('a', { ...OPUS, model: null });
    expect(narrow.view().namesModel).toBe(false);
    expect(selectModelInCard(narrow.view())).toBeNull();
    narrow.row.setStatus('a', OPUS);
    expect(selectModelInCard(narrow.view())?.model).toBe('Opus');
});

test('the card names no model while the status reports none, also after one it dropped', () => {
    const { row, view } = setUp();
    row.setStatus('a', OPUS);
    row.dropModel();
    expect(selectModelInCard(view())?.model).toBe('Opus');
    row.setStatus('a', { ...OPUS, model: null });
    expect(selectModelInCard(view())).toBeNull();
});

test('the idle pill leaves room for the return arrow only while it shows', () => {
    const { row, pillRoom } = setUp();
    expect(pillRoom()).toBe(416);
    row.setReturnShown(true);
    expect(pillRoom()).toBe(416 - 8 - 38);
    row.setReturnShown(false);
    expect(pillRoom()).toBe(416);
});

test('a panel that leaves late takes only its own pill and card', () => {
    const { row, view, detachPill } = setUp();
    row.setStatus('a', OPUS);
    const leaveCard = row.attachCard({ id: 'old', open: false, toggle: () => {} });
    row.attachPill({ node: box('div', 416, 38), measure: () => ({ words: 300, icons: [30], end: 26, more: 16 }), draw: () => ({ widthPx: 56 }) });
    row.attachCard({ id: 'new', open: false, toggle: () => {} });
    leaveCard();
    detachPill();
    row.fit();
    expect(view().card?.id).toBe('new');
    expect(view().statusRoomPx).toBe(416 - 8 - 56);
});

test('the status gets what the pill leaves, and the whole row once the pill is gone', () => {
    const { row, view, detachPill } = setUp();
    row.setStatus('a', OPUS);
    expect(view().statusRoomPx).toBe(416 - 8 - 86);
    detachPill();
    expect(view().statusRoomPx).toBe(416);
});
