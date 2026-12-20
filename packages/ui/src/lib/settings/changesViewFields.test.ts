import { afterEach, describe, expect, test } from 'bun:test';

import { phoneChangesViewMode } from '@/stores/ui/changesViewMode';
import { useUIStore } from '@/stores/useUIStore';
import { applySettingsToStores, parseSettingsDocument } from './registry';

const originalOptions = useUIStore.persist.getOptions();
const originalState = useUIStore.getState();
afterEach(() => {
  useUIStore.persist.setOptions(originalOptions);
  useUIStore.setState(originalState, true);
});

type Saved = Parameters<NonNullable<typeof originalOptions.storage>['setItem']>[1];

const storeHolding = (initial: Saved) => {
  let saved = initial;
  useUIStore.persist.setOptions({ storage: {
    getItem: () => saved,
    setItem: (_name, value) => { saved = value; },
    removeItem: () => undefined,
  } });
  return () => saved;
};

const sync = (document: { gitChangesViewMode: 'flat' | 'tree'; gitChangesViewModeExplicit?: boolean }) => applySettingsToStores(parseSettingsDocument(document) ?? {}, 'read');
const shown = () => ({ wide: useUIStore.getState().gitChangesViewMode, phone: phoneChangesViewMode(useUIStore.getState()) });

describe('Changes view setting', () => {
  test('a new user sees the tree in the wide panel and the flat list on the phone', () => {
    useUIStore.setState(useUIStore.getInitialState(), true);
    expect(shown()).toEqual({ wide: 'tree', phone: 'flat' });
  });

  for (const [stored, phone] of [['flat', 'flat'], ['tree', 'tree']] as const) {
    test(`a local ${stored} from before the reset keeps today's look`, async () => {
      storeHolding({ version: 34, state: { ...useUIStore.getInitialState(), gitChangesViewMode: stored } });
      await useUIStore.persist.rehydrate();
      expect(shown()).toEqual({ wide: 'tree', phone });
    });
  }

  test('a pick of Flat list survives a reload', async () => {
    const saved = storeHolding({ version: originalOptions.version, state: useUIStore.getInitialState() });
    useUIStore.getState().setGitChangesViewMode('flat');
    const afterPick = saved();
    useUIStore.setState(useUIStore.getInitialState(), true);
    storeHolding(afterPick);
    await useUIStore.persist.rehydrate();
    expect(shown()).toEqual({ wide: 'flat', phone: 'flat' });
  });

  test('sync applies picks and the reset state', () => {
    sync({ gitChangesViewMode: 'flat', gitChangesViewModeExplicit: true });
    expect(shown()).toEqual({ wide: 'flat', phone: 'flat' });
    sync({ gitChangesViewMode: 'tree', gitChangesViewModeExplicit: true });
    expect(shown()).toEqual({ wide: 'tree', phone: 'tree' });
    sync({ gitChangesViewMode: 'tree', gitChangesViewModeExplicit: false });
    expect(shown()).toEqual({ wide: 'tree', phone: 'flat' });
  });

  test('an unmarked flat from an older server changes neither the default nor a local pick', () => {
    useUIStore.setState(useUIStore.getInitialState(), true);
    sync({ gitChangesViewMode: 'flat' });
    expect(shown()).toEqual({ wide: 'tree', phone: 'flat' });
    useUIStore.getState().setGitChangesViewMode('flat');
    sync({ gitChangesViewMode: 'flat' });
    expect(shown()).toEqual({ wide: 'flat', phone: 'flat' });
  });
});
