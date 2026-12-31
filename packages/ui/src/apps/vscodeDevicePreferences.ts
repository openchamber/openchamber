import {
  vscodeDevicePreferencesSchema,
  type VSCodeDevicePreferences,
  type VSCodeDevicePreferencesHost,
} from '@/lib/vscodeDevicePreferences';
import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';
import { useUIStore } from '@/stores/useUIStore';

const KEYS = vscodeDevicePreferencesSchema.keyof().options;

const read = (): Required<VSCodeDevicePreferences> => ({
  alwaysShowScrollbars: useUIStore.getState().alwaysShowScrollbars,
  animatedActivityIndicators: useSessionDisplayStore.getState().animatedActivityIndicators,
  questionsInChat: useUIStore.getState().questionsInChat,
});

const write = ({ alwaysShowScrollbars, animatedActivityIndicators, questionsInChat }: VSCodeDevicePreferences): void => {
  if (alwaysShowScrollbars !== undefined) useUIStore.getState().setAlwaysShowScrollbars(alwaysShowScrollbars);
  if (animatedActivityIndicators !== undefined) {
    useSessionDisplayStore.getState().setAnimatedActivityIndicators(animatedActivityIndicators);
  }
  if (questionsInChat !== undefined) useUIStore.getState().setQuestionsInChat(questionsInChat);
};

export const connectVSCodeDevicePreferences = (
  host: VSCodeDevicePreferencesHost,
  { isSettingsView, onFailure }: { isSettingsView: boolean; onFailure: (error: Error) => void },
) => {
  let known = read();
  let applying = false;
  const changedHere = new Set<keyof VSCodeDevicePreferences>();

  const save = (changes: VSCodeDevicePreferences) => {
    void host.save(changes).catch(onFailure);
  };

  const apply = (changes: VSCodeDevicePreferences) => {
    applying = true;
    try {
      write(changes);
    } finally {
      applying = false;
    }
  };

  const onStoreChange = () => {
    const next = read();
    const changed = KEYS.filter((key) => next[key] !== known[key]);
    known = next;
    if (applying || changed.length === 0) return;
    for (const key of changed) changedHere.add(key);
    save(Object.fromEntries(changed.map((key) => [key, next[key]])));
  };

  const stops = [
    useUIStore.subscribe(onStoreChange),
    useSessionDisplayStore.subscribe(onStoreChange),
    host.onChange(apply),
  ];

  const ready = host.read().then((shared) => {
    const unshared = isSettingsView ? KEYS.filter((key) => shared[key] === undefined && !changedHere.has(key)) : [];
    for (const key of changedHere) delete shared[key];
    apply(shared);
    if (unshared.length > 0) save(Object.fromEntries(unshared.map((key) => [key, read()[key]])));
  }).catch(onFailure);

  return {
    ready,
    dispose: () => {
      for (const stop of stops) stop();
    },
  };
};
