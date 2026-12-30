import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { toast as sonnerToast } from 'sonner';
import { useI18nStore } from '@/lib/i18n/store';
import { dict as ukrainian } from '@/lib/i18n/messages/uk';
import { emptyNotificationIndex, useNotificationStore } from '@/sync/notification-store';
import { closeRecordedToast, toast } from './toast';

const resetStore = () => {
  useNotificationStore.setState({
    list: [],
    listsByRuntime: {},
    index: emptyNotificationIndex(),
  });
};

describe('toast write path', () => {
  beforeEach(() => {
    resetStore();
  });

  test('records success and error toasts as unread rows', () => {
    toast.success('Copied');
    toast.error('Failed', { description: 'network' });
    const titles = useNotificationStore.getState().list.map((item) => item.title);
    expect(titles).toContain('Copied');
    expect(titles).toContain('Failed');
    const success = useNotificationStore.getState().list.find((item) => item.title === 'Copied');
    const error = useNotificationStore.getState().list.find((item) => item.title === 'Failed');
    expect(success?.severity).toBe('success');
    expect(success?.read).toBe(false);
    expect(error?.severity).toBe('error');
    expect(error?.body).toBe('network');
    expect(error?.read).toBe(false);
  });

  test('persist false skips history', () => {
    toast.success('Transient', { persist: false });
    expect(useNotificationStore.getState().list).toEqual([]);
  });

  test('a repeated error shows a fresh toast while the inbox row dedupes', () => {
    const historyStart = sonnerToast.getHistory().length;
    toast.error('Failed to fetch');
    toast.error('Failed to fetch');
    const shown = sonnerToast.getHistory().slice(historyStart);
    expect(shown).toHaveLength(2);
    const ids = shown.map((entry) => ('id' in entry ? entry.id : undefined));
    expect(new Set(ids).size).toBe(2);
    expect(useNotificationStore.getState().list).toHaveLength(1);
    expect(useNotificationStore.getState().list[0]?.count).toBe(2);
  });

  test('timeout leaves unread while dismiss keeps the row as read', () => {
    toast.info('Still here');
    const id = useNotificationStore.getState().list[0]?.id;
    expect(id).toBeTruthy();
    closeRecordedToast(id ?? null, true);
    expect(useNotificationStore.getState().list[0]?.read).toBe(false);
    closeRecordedToast(id ?? null, false);
    expect(useNotificationStore.getState().list[0]?.read).toBe(true);
    expect(useNotificationStore.getState().list).toHaveLength(1);
  });
});

const initial = useI18nStore.getState();
afterEach(() => useI18nStore.setState(initial, true));

test('the copy action of an error or a warning speaks the interface language', () => {
  useI18nStore.setState({ dictionary: ukrainian });
  const historyStart = sonnerToast.getHistory().length;
  toast.error('Broken');
  toast.warning('Careful');
  const labels = sonnerToast.getHistory().slice(historyStart).map((entry) => (
    'action' in entry && entry.action && typeof entry.action === 'object' && 'label' in entry.action ? entry.action.label : null
  ));
  expect(labels).toEqual(['Копіювати', 'Копіювати']);
});
