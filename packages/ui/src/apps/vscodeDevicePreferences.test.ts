import { afterEach, describe, expect, test } from 'bun:test';
import type { VSCodeDevicePreferences } from '@/lib/vscodeDevicePreferences';
import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';
import { useUIStore } from '@/stores/useUIStore';
import { connectVSCodeDevicePreferences } from './vscodeDevicePreferences';

const reset = () => {
  useSessionDisplayStore.setState({ animatedActivityIndicators: false });
  useUIStore.setState({ alwaysShowScrollbars: false, questionsInChat: false });
};

/** A stand-in for the extension host: settles the read when told to and records the saves. */
const createHost = (isSettingsView: boolean) => {
  const saved: VSCodeDevicePreferences[] = [];
  const failures: Error[] = [];
  let resolveRead!: (stored: VSCodeDevicePreferences) => void;
  let rejectRead!: (error: Error) => void;
  const read = new Promise<VSCodeDevicePreferences>((resolve, reject) => {
    resolveRead = resolve;
    rejectRead = reject;
  });
  let notify: (changes: VSCodeDevicePreferences) => void = () => {};
  const connection = connectVSCodeDevicePreferences({
    read: () => read,
    save: async (changes) => { saved.push(changes); },
    onChange: (listener) => {
      notify = listener;
      return () => { notify = () => {}; };
    },
  }, { isSettingsView, onFailure: (error) => { failures.push(error); } });
  return {
    saved,
    failures,
    connection,
    notify: (changes: VSCodeDevicePreferences) => notify(changes),
    answer: (stored: VSCodeDevicePreferences) => {
      resolveRead(stored);
      return connection.ready;
    },
    fail: (error: Error) => {
      rejectRead(error);
      return connection.ready;
    },
  };
};

describe('VS Code device preferences', () => {
  let dispose = () => {};

  afterEach(() => {
    dispose();
    reset();
  });

  const connect = ({ isSettingsView = false } = {}) => {
    const host = createHost(isSettingsView);
    dispose = host.connection.dispose;
    return host;
  };

  test('saves only the preference changed in this webview', async () => {
    reset();
    const { saved, answer } = connect();
    await answer({});

    useSessionDisplayStore.getState().setAnimatedActivityIndicators(true);
    useUIStore.getState().setSidebarOpen(!useUIStore.getState().isSidebarOpen);

    expect(saved).toEqual([{ animatedActivityIndicators: true }]);
  });

  test('applies a change another webview saved without saving it back', async () => {
    reset();
    const { saved, answer, notify } = connect();
    await answer({});

    notify({ animatedActivityIndicators: true, alwaysShowScrollbars: true, questionsInChat: true });

    expect(useSessionDisplayStore.getState().animatedActivityIndicators).toBe(true);
    expect(useUIStore.getState().alwaysShowScrollbars).toBe(true);
    expect(useUIStore.getState().questionsInChat).toBe(true);
    expect(saved).toEqual([]);
  });

  test('takes the host values over its own when it opens', async () => {
    reset();
    useUIStore.setState({ alwaysShowScrollbars: true });
    const { saved, answer } = connect();

    await answer({ animatedActivityIndicators: true, alwaysShowScrollbars: false });

    expect(useSessionDisplayStore.getState().animatedActivityIndicators).toBe(true);
    expect(useUIStore.getState().alwaysShowScrollbars).toBe(false);
    expect(saved).toEqual([]);
  });

  test('the Settings view hands over what it shows, an off value included', async () => {
    reset();
    useSessionDisplayStore.setState({ animatedActivityIndicators: true });
    const { saved, answer } = connect({ isSettingsView: true });

    await answer({ questionsInChat: false });

    expect(saved).toEqual([{ alwaysShowScrollbars: false, animatedActivityIndicators: true }]);
  });

  test('a chat view does not hand over its stored values', async () => {
    reset();
    useSessionDisplayStore.setState({ animatedActivityIndicators: true });
    const { saved, answer } = connect();

    await answer({});

    expect(saved).toEqual([]);
    expect(useSessionDisplayStore.getState().animatedActivityIndicators).toBe(true);
  });

  test('reports a failed read, hands nothing over and still saves later changes', async () => {
    reset();
    const { saved, failures, fail } = connect({ isSettingsView: true });

    await fail(new Error('bridge unavailable'));
    useUIStore.getState().setQuestionsInChat(true);

    expect(failures.map((error) => error.message)).toEqual(['bridge unavailable']);
    expect(saved).toEqual([{ questionsInChat: true }]);
  });

  test('keeps a change made while the host was still answering', async () => {
    reset();
    const { answer } = connect();

    useSessionDisplayStore.getState().setAnimatedActivityIndicators(true);
    await answer({ animatedActivityIndicators: false, questionsInChat: true });

    expect(useSessionDisplayStore.getState().animatedActivityIndicators).toBe(true);
    expect(useUIStore.getState().questionsInChat).toBe(true);
  });
});
