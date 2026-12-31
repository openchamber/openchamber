import React from 'react';
import { captureSecretRoute, type SecretRoute } from '@/lib/environmentApi';
import { reportSettingsSaveState } from '@/lib/persistence';

type Answer = { secretRoute: SecretRoute };

type AnswerOrder = {
  isOpen: () => boolean;
  read: <T extends Answer>(request: () => Promise<T>, show: (answer: T) => void, fail: (keepsView: boolean) => void) => void;
  refresh: () => void;
  write: <T extends Answer>(request: () => Promise<T>, show: (answer: T) => void) => Promise<void>;
  save: <T extends Answer>(request: () => Promise<T>, show: (answer: T) => void) => Promise<void>;
};

type Section = {
  open: boolean;
  shown: SecretRoute | null;
  version: number;
  reread: () => void;
  refresh: () => void;
};

type PendingSaves = { key: string; route: SecretRoute; count: number; settled: Set<() => void> };

const pendingSaves = new Set<PendingSaves>();

const pendingSavesOf = (key: string) => [...pendingSaves].find((pending) => pending.key === key && pending.route());

const createSection = (): Section => {
  const section: Section = {
    open: false,
    shown: null,
    version: 0,
    reread: () => undefined,
    refresh: () => {
      section.version += 1;
      if (section.open) section.reread();
    },
  };
  return section;
};

const isCurrent = (section: Section, version: number, route: SecretRoute) => section.open && section.version === version && route();

export const useAnswerOrder = (key: string): AnswerOrder => {
  const [section] = React.useState(createSection);

  React.useEffect(() => {
    section.open = true;
    const pending = pendingSavesOf(key);
    pending?.settled.add(section.refresh);
    return () => {
      section.open = false;
      pending?.settled.delete(section.refresh);
    };
  }, [key, section]);

  return React.useMemo(() => {
    const display = <T extends Answer>(answer: T, show: (answer: T) => void) => {
      section.version += 1;
      section.shown = answer.secretRoute;
      show(answer);
    };
    const order: AnswerOrder = {
      isOpen: () => section.open,
      refresh: section.refresh,
      read: (request, show, fail) => {
        if (!section.open) return;
        section.reread = () => order.read(request, show, fail);
        const { version } = section;
        const route = captureSecretRoute();
        request().then((answer) => {
          if (isCurrent(section, version, answer.secretRoute)) display(answer, show);
        }, () => {
          if (isCurrent(section, version, route)) fail(section.shown?.() === true);
        });
      },
      write: async (request, show) => {
        const { version } = section;
        const route = captureSecretRoute();
        try {
          const answer = await request();
          if (isCurrent(section, version, answer.secretRoute)) display(answer, show);
          else section.refresh();
        } catch (error) {
          if (section.version !== version || !route()) section.refresh();
          throw error;
        }
      },
      save: async (request, show) => {
        const pending = pendingSavesOf(key) ?? { key, route: captureSecretRoute(), count: 0, settled: new Set<() => void>() };
        pendingSaves.add(pending);
        pending.count += 1;
        reportSettingsSaveState('saving');
        const settle = () => {
          pending.count -= 1;
          if (pending.count === 0) pendingSaves.delete(pending);
          for (const refresh of pending.settled) if (refresh !== section.refresh) refresh();
          return pending.count === 0;
        };
        try {
          await order.write(request, show);
        } catch (error) {
          settle();
          reportSettingsSaveState('error');
          throw error;
        }
        if (settle()) reportSettingsSaveState('saved');
      },
    };
    return order;
  }, [key, section]);
};
