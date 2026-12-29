import React, { act } from 'react';
import { afterAll, afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createRoot, type Root } from 'react-dom/client';

import { installDom } from './engine/native/testing/dom';

const dom = installDom();
const { useConfigStore } = await import('@/stores/useConfigStore');
const { I18nProvider } = await import('@/lib/i18n');
const { MobileEffortButton } = await import('./MobileEffortButton');

const config = useConfigStore.getState();
let root: Root;
let container: HTMLElement;
let opened: number;

const button = () => {
    const found = container.querySelector('button');
    if (!found) throw new Error('no effort button');
    return found;
};
const pointer = (type: 'pointerdown' | 'pointerup') => act(async () => {
    button().dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: 'touch' }));
});

beforeEach(async () => {
    useConfigStore.setState({
        currentProviderId: 'openai', currentModelId: 'gpt', currentVariant: 'low',
        currentVariantSelection: { override: 'low', inherited: undefined },
        getCurrentModelVariants: () => ['low', 'high'],
    });
    opened = 0;
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root.render(<I18nProvider><MobileEffortButton onOpenThinking={() => { opened += 1; }} /></I18nProvider>));
});
afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    useConfigStore.setState(config, true);
});
afterAll(async () => { await dom.restore(); });

describe('the phone effort button', () => {
    test('a tap opens the level list and leaves the level alone', async () => {
        await pointer('pointerdown');
        await pointer('pointerup');
        await act(async () => { button().click(); });
        expect(useConfigStore.getState().currentVariant).toBe('low');
        expect(button().textContent).toBe('/Low');
        expect(opened).toBe(1);
    });
});
