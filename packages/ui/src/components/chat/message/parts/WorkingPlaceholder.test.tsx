import { afterAll, describe, expect, jest, setSystemTime, spyOn, test } from 'bun:test';
import { setImmediate } from 'node:timers';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Window } from 'happy-dom';
import { I18nProvider } from '@/lib/i18n';
import type { RetryInfo } from '@/hooks/useRetryText';
import { useUIStore } from '@/stores/useUIStore';
import { withActivityRow } from '@/test/withActivityRow';
import { WorkingPlaceholder as Placeholder } from './WorkingPlaceholder';

const WorkingPlaceholder = withActivityRow(Placeholder);

const browser = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, {
  window: browser,
  document: browser.document,
  navigator: browser.navigator,
  Node: browser.Node,
  Element: browser.Element,
  HTMLElement: browser.HTMLElement,
  SVGElement: browser.SVGElement,
  Event: browser.Event,
  MouseEvent: browser.MouseEvent,
  getComputedStyle: browser.getComputedStyle.bind(browser),
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
  cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
  IS_REACT_ACT_ENVIRONMENT: true,
});

afterAll(() => {
  browser.close();
});

describe('WorkingPlaceholder retry line', () => {
  const now = new Date(2026, 0, 5, 10, 0);
  const at = (hours: number, minutes = 0, day = 5) => new Date(2026, 0, day, hours, minutes).getTime();
  const withRetry = async (retryInfo: RetryInfo, check: (line: () => (string | null | undefined)[]) => Promise<void> | void) => {
    jest.useFakeTimers();
    setSystemTime(now);
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => root.render(<I18nProvider><WorkingPlaceholder isWorking status={null} retryInfo={retryInfo} /></I18nProvider>));
      const line = container.querySelector('[role="status"]');
      await check(() => [line?.textContent, line?.getAttribute('aria-label')].map((text) => text?.replaceAll('\u202f', ' ')));
    } finally {
      await act(async () => { root.unmount(); });
      container.remove();
      jest.useRealTimers();
      setSystemTime();
    }
  };

  const onPhone = async (check: () => Promise<void>) => {
    useUIStore.setState({ isMobile: true });
    browser.happyDOM.setViewport({ width: 390, height: 844 });
    try {
      await check();
    } finally {
      useUIStore.setState({ isMobile: false });
      browser.happyDOM.setViewport({ width: 1024, height: 768 });
    }
  };

  const cases: [name: string, retryInfo: RetryInfo, clause: string, sentence: string][] = [
    ['the next try', { attempt: 1, next: 30_000 }, 'Retrying in 30s', 'Retrying in 30s'],
    ['the attempt only in the full sentence', { attempt: 3, next: 30_000 }, 'Retrying in 30s', 'Retrying in 30s (attempt 3)'],
    ['a retry without a time', { attempt: 2 }, 'Retrying', 'Retrying (attempt 2)'],
    ['a limit that ends after the next try', { attempt: 2, next: 30_000, resetsAt: at(14, 30) }, 'Limit resets at 2:30 PM', 'Limit resets at 2:30 PM · Retrying in 30s (attempt 2)'],
    ['the day of a limit that ends later', { next: 30_000, resetsAt: at(9, 0, 7) }, 'Limit resets Jan 7, 9:00 AM', 'Limit resets Jan 7, 9:00 AM · Retrying in 30s'],
    ['no limit that ends with the next try', { next: at(11), resetsAt: at(11) }, 'Retrying in 1h', 'Retrying in 1h'],
    ['a coming limit without a next try', { resetsAt: at(11) }, 'Limit resets at 11:00 AM', 'Limit resets at 11:00 AM · Retrying'],
    ['no limit that is over', { resetsAt: at(9) }, 'Retrying', 'Retrying'],
  ];
  for (const [name, retryInfo, clause, sentence] of cases) {
    test(`a phone shows ${name}`, () => onPhone(() => withRetry(retryInfo, (line) => {
      expect(line()).toEqual([clause, sentence]);
    })));
    test(`a wider layout says all of it: ${sentence}`, () => withRetry(retryInfo, (line) => {
      expect(line()).toEqual([sentence, sentence]);
    }));
  }

  test('counts down to the try and then drops the time', () => withRetry({ attempt: 2, next: 30_000 }, async (line) => {
    await act(async () => { jest.advanceTimersByTime(10_000); });
    expect(line()).toEqual(['Retrying in 20s (attempt 2)', 'Retrying in 20s (attempt 2)']);
    await act(async () => { jest.advanceTimersByTime(21_000); });
    expect(line()).toEqual(['Retrying (attempt 2)', 'Retrying (attempt 2)']);
  }));
});

test('a tablet in the mobile app keeps the full retry text', async () => {
  useUIStore.setState({ isMobile: true });
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(<I18nProvider><WorkingPlaceholder isWorking status={null} retryInfo={{ attempt: 2 }} /></I18nProvider>));
  expect(container.querySelector('[role="status"]')?.textContent).toBe('Retrying (attempt 2)');
  await act(async () => { root.unmount(); });
  container.remove();
  useUIStore.setState({ isMobile: false });
});

describe('WorkingPlaceholder provider mark', () => {
  test('a chosen provider icon wins over the remote logo', async () => {
    useUIStore.setState({ customProviderIcons: { sharellm: 'server' } });
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(
        <I18nProvider>
          <WorkingPlaceholder
            isWorking
            status={{ key: 'chat.agentStatus.thinking' }}
            providerId="sharellm"
          />
        </I18nProvider>,
      );
    });

    const mark = container.querySelector('use');
    expect(mark?.getAttribute('href')).toBe('#oc-server');
    expect(container.querySelector('img')).toBeNull();

    await act(async () => {
      root.unmount();
    });
    container.remove();
    useUIStore.setState({ customProviderIcons: {} });
  });

  test('a failed remote logo leaves the chip empty and unannounced through retries', async () => {
    jest.useFakeTimers();
    const requests = spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 503 }));
    useUIStore.setState({ customProviderIcons: {} });
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(
          <I18nProvider>
            <WorkingPlaceholder
              isWorking
              status={{ key: 'chat.agentStatus.thinking' }}
              providerId="sharellm"
            />
          </I18nProvider>,
        );
      });
      const expectEmptyMark = () => {
        expect(container.querySelector('img, [role="img"], use')).toBeNull();
        expect(container.querySelector('[role="status"]')?.getAttribute('aria-label')).not.toContain('sharellm');
      };
      expectEmptyMark();
      for (const delay of [1_500, 5_000, 30_000]) {
        await act(async () => {
          jest.advanceTimersByTime(delay);
          await new Promise<void>((resolve) => setImmediate(resolve));
        });
        expectEmptyMark();
      }
      expect(requests.mock.calls.filter(([url]) => url === 'https://models.dev/logos/sharellm.svg')).toHaveLength(4);
    } finally {
      await act(async () => { root.unmount(); });
      container.remove();
      requests.mockRestore();
      jest.useRealTimers();
    }
  });
});
