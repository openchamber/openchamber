import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { toast } from '@/components/ui/toast';
import { useUpdateStore } from '@/stores/useUpdateStore';
import { useUpdatePolling } from './useUpdatePolling';

function Probe() {
  useUpdatePolling();
  return null;
}

// The main process hands each failure to one window: the first claim for an id wins and every later
// claim for it is refused. A test shares one record between windows and launches.
const sharedClaimRecord = () => {
  const handedOver = new Set<string>();
  return (id: string) => {
    if (handedOver.has(id)) return false;
    handedOver.add(id);
    return true;
  };
};

describe('useUpdatePolling install failure notice', () => {
  let notice: ReturnType<typeof spyOn<typeof toast, 'error'>>;

  // A test can start a window hidden, take focus away the way a minimized window does, answer the
  // main process's claim, and run the timers a pending notice schedules.
  type Mount = (() => Promise<void>) & {
    close: () => Promise<void>;
    show: () => Promise<void>;
    focus: () => Promise<void>;
    focusSilently: () => Promise<void>;
    run: (delay: number) => Promise<void>;
    scheduled: (delay: number) => boolean;
    claims: string[];
  };
  const withWindow = async (
    run: (mount: Mount) => Promise<void>,
    { hidden = false, unfocused = false, claim }: { hidden?: boolean; unfocused?: boolean; claim?: (id: string) => boolean | Promise<boolean> } = {},
  ) => {
    const dom = new Window({ url: 'http://update.test' });
    let visibility: DocumentVisibilityState = hidden ? 'hidden' : 'visible';
    let focused = !unfocused;
    Object.defineProperty(dom.document, 'visibilityState', { configurable: true, get: () => visibility });
    Object.defineProperty(dom.document, 'hasFocus', { configurable: true, value: () => focused });
    const claims: string[] = [];
    if (claim) {
      Object.defineProperty(dom, '__OPENCHAMBER_DESKTOP__', {
        configurable: true,
        value: {
          invoke: async (command: string, args: { id?: unknown }) => {
            if (command !== 'desktop_claim_update_install_failure') return null;
            claims.push(String(args?.id));
            return { claimed: await claim(String(args?.id)) };
          },
        },
      });
    }
    const timers: { id: number; callback: () => void; delay: number }[] = [];
    let nextTimerId = 1;
    const setTimeoutStub = (callback: () => void, delay = 0) => {
      const id = nextTimerId;
      nextTimerId += 1;
      timers.push({ id, callback, delay });
      return id;
    };
    const clearTimeoutStub = (id: number) => {
      const index = timers.findIndex((timer) => timer.id === id);
      if (index >= 0) timers.splice(index, 1);
    };
    Object.defineProperty(dom, 'setTimeout', { configurable: true, value: setTimeoutStub });
    Object.defineProperty(dom, 'clearTimeout', { configurable: true, value: clearTimeoutStub });
    const values = {
      window: dom, document: dom.document, navigator: dom.navigator,
      IS_REACT_ACT_ENVIRONMENT: true,
      setTimeout: setTimeoutStub,
      clearTimeout: clearTimeoutStub,
    };
    const saved = Object.keys(values).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
    for (const [key, value] of Object.entries(values)) {
      Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    }
    let root: Root | null = null;
    const unmount = async () => {
      const current = root;
      root = null;
      await act(async () => current?.unmount());
    };
    const mount = async () => {
      await unmount();
      root = createRoot(document.body.appendChild(document.createElement('div')));
      await act(async () => root?.render(<Probe />));
    };
    const show = async () => {
      visibility = 'visible';
      await act(async () => { dom.document.dispatchEvent(new dom.Event('visibilitychange')); });
    };
    const focus = async () => {
      focused = true;
      await act(async () => { dom.dispatchEvent(new dom.Event('focus')); });
    };
    const focusSilently = async () => {
      focused = true;
      await act(async () => {});
    };
    const runTimer = async (delay: number) => {
      const timer = timers.find((entry) => entry.delay === delay);
      if (!timer) throw new Error(`no timer is scheduled with ${delay}ms`);
      timers.splice(timers.indexOf(timer), 1);
      await act(async () => { timer.callback(); });
    };
    const scheduled = (delay: number) => timers.some((entry) => entry.delay === delay);
    try {
      await run(Object.assign(mount, { close: unmount, show, focus, focusSilently, run: runTimer, scheduled, claims }));
    } finally {
      await unmount();
      for (const [key, descriptor] of saved) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else Reflect.deleteProperty(globalThis, key);
      }
      await dom.happyDOM.close();
    }
  };

  // The notice waits for the main process to answer its claim.
  const settle = async () => {
    await act(async () => {
      for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
    });
  };

  const announce = async (installFailure: string | null, installFailureId: string | null) => {
    await act(async () => {
      useUpdateStore.setState({ installFailure, installFailureId });
    });
    await settle();
  };

  beforeEach(() => {
    notice = spyOn(toast, 'error').mockImplementation(() => 'notice');
    useUpdateStore.setState({
      installFailure: null,
      installFailureId: null,
      info: { available: true, currentVersion: '2.12.0', version: '2.12.1' },
    });
  });

  afterEach(() => {
    notice.mockRestore();
  });

  test('a recorded failure is announced with the running version when the main process hands it over, once per failure', async () => {
    await withWindow(async (mount) => {
      await mount();
      expect(notice).not.toHaveBeenCalled();

      await announce('The downloaded AppImage is damaged.', 'failure-a');
      expect(notice).toHaveBeenCalledTimes(1);
      const [title, options] = notice.mock.calls[0];
      expect(title).toContain('2.12.0');
      expect(options?.description).toBe('The downloaded AppImage is damaged.');

      await announce(null, null);
      await announce('The downloaded AppImage is damaged.', 'failure-a');
      expect(notice).toHaveBeenCalledTimes(1);

      await announce('No update filepath provided', 'failure-b');
      expect(notice).toHaveBeenCalledTimes(2);
      expect(notice.mock.calls[1][1]?.description).toBe('No update filepath provided');
      expect(mount.claims).toEqual(['failure-a', 'failure-b']);
    }, { claim: sharedClaimRecord() });
  });

  test('a renderer that mounts with the failure already recorded announces it', async () => {
    useUpdateStore.setState({ installFailure: 'The command is disabled and cannot be executed', installFailureId: 'failure-c' });

    await withWindow(async (mount) => {
      await mount();
      await settle();

      expect(mount.claims).toEqual(['failure-c']);
      expect(notice).toHaveBeenCalledTimes(1);
      expect(notice.mock.calls[0][1]?.description).toBe('The command is disabled and cannot be executed');
    }, { claim: sharedClaimRecord() });
  });

  test('a window the user cannot see waits, and announces the failure when it comes into view', async () => {
    useUpdateStore.setState({ installFailure: 'The downloaded AppImage is damaged.', installFailureId: 'failure-d' });

    await withWindow(async (mount) => {
      await mount();
      await settle();
      expect(mount.claims).toEqual([]);
      expect(notice).not.toHaveBeenCalled();

      await mount.show();
      await settle();

      expect(mount.claims).toEqual(['failure-d']);
      expect(notice).toHaveBeenCalledTimes(1);
      expect(notice.mock.calls[0][1]?.description).toBe('The downloaded AppImage is damaged.');
    }, { hidden: true, claim: sharedClaimRecord() });
  });

  test('a minimized window whose page still reports visible waits for focus', async () => {
    useUpdateStore.setState({ installFailure: 'The downloaded AppImage is damaged.', installFailureId: 'failure-h' });

    await withWindow(async (mount) => {
      await mount();
      await settle();
      expect(notice).not.toHaveBeenCalled();

      await mount.show();
      await settle();
      expect(notice).not.toHaveBeenCalled();

      await mount.focus();
      await settle();
      expect(notice).toHaveBeenCalledTimes(1);
      expect(notice.mock.calls[0][1]?.description).toBe('The downloaded AppImage is damaged.');
    }, { unfocused: true, claim: sharedClaimRecord() });
  });

  test('a window that regains focus after the reason is gone announces nothing', async () => {
    useUpdateStore.setState({ installFailure: 'The downloaded AppImage is damaged.', installFailureId: 'failure-i' });

    await withWindow(async (mount) => {
      await mount();
      await announce(null, null);
      await mount.focus();
      await settle();

      expect(mount.claims).toEqual([]);
      expect(notice).not.toHaveBeenCalled();
    }, { unfocused: true, claim: sharedClaimRecord() });
  });

  test('a pending notice re-checks on its own when the window raises no event', async () => {
    useUpdateStore.setState({ installFailure: 'The downloaded AppImage is damaged.', installFailureId: 'failure-j' });

    await withWindow(async (mount) => {
      await mount();
      expect(notice).not.toHaveBeenCalled();
      expect(mount.scheduled(1_000)).toBe(true);

      await mount.run(1_000);
      await settle();
      expect(notice).not.toHaveBeenCalled();
      expect(mount.scheduled(2_000)).toBe(true);

      await mount.focusSilently();
      await mount.run(2_000);
      await settle();
      expect(notice).toHaveBeenCalledTimes(1);
      expect(notice.mock.calls[0][1]?.description).toBe('The downloaded AppImage is damaged.');
      expect(mount.scheduled(4_000)).toBe(false);
    }, { unfocused: true, claim: sharedClaimRecord() });
  });

  test('an event that announces the failure leaves no re-check behind', async () => {
    useUpdateStore.setState({ installFailure: 'The downloaded AppImage is damaged.', installFailureId: 'failure-m' });

    await withWindow(async (mount) => {
      await mount();
      expect(mount.scheduled(1_000)).toBe(true);

      await mount.focus();
      await settle();

      expect(notice).toHaveBeenCalledTimes(1);
      expect(mount.scheduled(1_000)).toBe(false);
    }, { unfocused: true, claim: sharedClaimRecord() });
  });

  test('a pending re-check stops when the reason is cleared', async () => {
    useUpdateStore.setState({ installFailure: 'The downloaded AppImage is damaged.', installFailureId: 'failure-k' });

    await withWindow(async (mount) => {
      await mount();
      expect(mount.scheduled(1_000)).toBe(true);

      await announce(null, null);

      expect(mount.scheduled(1_000)).toBe(false);
      expect(notice).not.toHaveBeenCalled();
    }, { unfocused: true, claim: sharedClaimRecord() });
  });

  test('a pending re-check stops once another window of the app was handed the failure', async () => {
    const record = sharedClaimRecord();
    record('failure-l');
    useUpdateStore.setState({ installFailure: 'The downloaded AppImage is damaged.', installFailureId: 'failure-l' });

    await withWindow(async (mount) => {
      await mount();
      expect(mount.scheduled(1_000)).toBe(true);
      expect(mount.claims).toEqual([]);

      await mount.focusSilently();
      await mount.run(1_000);
      await settle();

      expect(mount.claims).toEqual(['failure-l']);
      expect(notice).not.toHaveBeenCalled();
      expect(mount.scheduled(2_000)).toBe(false);
    }, { unfocused: true, claim: record });
  });

  test('a window that reloads or another window of the same app does not announce a failure one window already showed', async () => {
    const record = sharedClaimRecord();
    useUpdateStore.setState({ installFailure: 'The downloaded AppImage is damaged.', installFailureId: 'failure-e' });

    await withWindow(async (mount) => {
      await mount();
      await settle();
      expect(notice).toHaveBeenCalledTimes(1);

      await mount();
      await settle();
      expect(mount.claims).toEqual(['failure-e', 'failure-e']);
      expect(notice).toHaveBeenCalledTimes(1);
    }, { claim: record });

    await withWindow(async (mount) => {
      await mount();
      await settle();

      expect(mount.claims).toEqual(['failure-e']);
      expect(notice).toHaveBeenCalledTimes(1);
    }, { claim: record });
  });

  test('a later launch does not announce a failure an earlier one showed', async () => {
    const record = sharedClaimRecord();
    record('failure-f');
    useUpdateStore.setState({ installFailure: 'The downloaded AppImage is damaged.', installFailureId: 'failure-f' });

    await withWindow(async (mount) => {
      await mount();
      await settle();

      expect(notice).not.toHaveBeenCalled();
    }, { claim: record });
  });

  test('a window asks the main process once while the answer is still on its way', async () => {
    let answer: (claimed: boolean) => void = () => {};
    const pending = new Promise<boolean>((resolve) => { answer = resolve; });
    useUpdateStore.setState({ installFailure: 'The downloaded AppImage is damaged.', installFailureId: 'failure-n' });

    await withWindow(async (mount) => {
      await mount();
      await settle();
      expect(mount.claims).toEqual(['failure-n']);
      expect(notice).not.toHaveBeenCalled();

      await mount.focus();
      await mount.show();
      await settle();
      expect(mount.claims).toEqual(['failure-n']);

      answer(true);
      await settle();

      expect(notice).toHaveBeenCalledTimes(1);
      expect(notice.mock.calls[0][1]?.description).toBe('The downloaded AppImage is damaged.');
    }, { claim: () => pending });
  });

  test('a reason cleared while the main process answers is not announced afterwards', async () => {
    let answer: (claimed: boolean) => void = () => {};
    const pending = new Promise<boolean>((resolve) => { answer = resolve; });
    useUpdateStore.setState({ installFailure: 'The downloaded AppImage is damaged.', installFailureId: 'failure-p' });

    await withWindow(async (mount) => {
      await mount();
      await settle();
      expect(mount.claims).toEqual(['failure-p']);

      await announce(null, null);
      answer(true);
      await settle();

      expect(notice).not.toHaveBeenCalled();
    }, { claim: () => pending });
  });

  test('a new attempt that starts while the main process answers is not announced for the attempt before it', async () => {
    let answer: (claimed: boolean) => void = () => {};
    const pending = new Promise<boolean>((resolve) => { answer = resolve; });
    useUpdateStore.setState({ installFailure: 'The downloaded AppImage is damaged.', installFailureId: 'failure-q' });

    await withWindow(async (mount) => {
      await mount();
      await settle();
      expect(mount.claims).toEqual(['failure-q']);

      await announce('No update filepath provided', 'failure-r');
      answer(true);
      await settle();

      const descriptions = notice.mock.calls.map(([, options]) => options?.description);
      expect(descriptions).not.toContain('The downloaded AppImage is damaged.');
      expect(descriptions).toEqual(['No update filepath provided']);
    }, { claim: () => pending });
  });

  test('a window that closes while the main process answers does not announce the failure', async () => {
    let answer: (claimed: boolean) => void = () => {};
    const pending = new Promise<boolean>((resolve) => { answer = resolve; });
    useUpdateStore.setState({ installFailure: 'The downloaded AppImage is damaged.', installFailureId: 'failure-s' });

    await withWindow(async (mount) => {
      await mount();
      await settle();
      expect(mount.claims).toEqual(['failure-s']);

      await mount.close();
      answer(true);
      await settle();

      expect(notice).not.toHaveBeenCalled();
    }, { claim: () => pending });
  });

  test('a failure is still announced when the main process cannot be reached', async () => {
    useUpdateStore.setState({ installFailure: 'The downloaded AppImage is damaged.', installFailureId: 'failure-o' });

    await withWindow(async (mount) => {
      await mount();
      await settle();

      expect(notice).toHaveBeenCalledTimes(1);
      expect(notice.mock.calls[0][1]?.description).toBe('The downloaded AppImage is damaged.');
    }, { claim: () => { throw new Error('the desktop bridge is gone'); } });
  });

  test('without a desktop bridge a failure is announced once in the window, not on every check', async () => {
    await withWindow(async (mount) => {
      await mount();

      await announce('The downloaded AppImage is damaged.', 'failure-g');
      await announce(null, null);
      await announce('The downloaded AppImage is damaged.', 'failure-g');

      expect(mount.claims).toEqual([]);
      expect(notice).toHaveBeenCalledTimes(1);
    });
  });
});
