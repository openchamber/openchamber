import { afterEach, expect, test } from 'bun:test';
import { toast as sonnerToast } from 'sonner';
import { useI18nStore } from '@/lib/i18n/store';
import { dict as ukrainian } from '@/lib/i18n/messages/uk';
import { toast } from './toast';

const initial = useI18nStore.getState();
afterEach(() => useI18nStore.setState(initial, true));

test('the copy action of an error or a warning speaks the interface language', () => {
  useI18nStore.setState({ dictionary: ukrainian });
  toast.error('Broken');
  toast.warning('Careful');
  const labels = sonnerToast.getHistory().map((entry) => (
    'action' in entry && entry.action && typeof entry.action === 'object' && 'label' in entry.action ? entry.action.label : null
  ));
  expect(labels).toEqual(['Копіювати', 'Копіювати']);
});
