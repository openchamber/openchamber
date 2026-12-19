import React from 'react';

import { forgetBrowserKeys } from '@/lib/account/browserKeys';
import { BROWSER_STEP_PARAM, cancelBrowserStep, checkBrowserStep, isTerminalProblem, type BrowserStepView } from '@/lib/account/browserLogin';
import { pageWindow } from '@/lib/pageWindow';
import { everyDelay } from '@/lib/timing/everyDelay';

const POLL_MS = 3_000;

const stepRequested = () => new URLSearchParams(globalThis.window ? pageWindow().location?.search ?? '' : '').get(BROWSER_STEP_PARAM) === 'browser';

const dropStepParam = () => {
  const url = new URL(pageWindow().location.href);
  if (!url.searchParams.has(BROWSER_STEP_PARAM)) return;
  url.searchParams.delete(BROWSER_STEP_PARAM);
  const { history } = pageWindow();
  history.replaceState(history.state, '', `${url.pathname}${url.search}${url.hash}`);
};

export type AccountBrowserStep = {
  view: BrowserStepView | null;
  retry: () => void;
  cancel: () => void;
};

export const useAccountBrowserStep = (browserRemoved: boolean, offered: boolean): AccountBrowserStep => {
  const [requested] = React.useState(stepRequested);
  const active = requested && offered;
  const [view, setView] = React.useState<BrowserStepView | null>(null);
  const busy = React.useRef(false);
  const generation = React.useRef(0);

  const check = React.useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    const started = generation.current;
    try {
      const next = await checkBrowserStep();
      if (started !== generation.current) return;
      if (next.kind === 'done') {
        pageWindow().location.assign(next.returnPath);
        return;
      }
      if (isTerminalProblem(next)) dropStepParam();
      setView(next);
    } catch {
      if (started === generation.current) setView({ kind: 'problem', reason: 'unknown' });
    } finally {
      if (started === generation.current) busy.current = false;
    }
  }, []);

  React.useEffect(() => {
    if (!active) return;
    setView({ kind: 'working' });
    void check();
  }, [active, check]);

  React.useEffect(() => {
    if (browserRemoved) void forgetBrowserKeys(null).catch(() => undefined);
  }, [browserRemoved]);

  const polling = view?.kind === 'code';
  React.useEffect(() => (polling ? everyDelay(POLL_MS, () => { void check(); }) : undefined), [polling, check]);

  const retry = React.useCallback(() => {
    setView({ kind: 'working' });
    void check();
  }, [check]);

  const cancel = React.useCallback(() => {
    generation.current += 1;
    busy.current = false;
    dropStepParam();
    setView({ kind: 'problem', reason: 'cancelled' });
    void cancelBrowserStep().catch(() => undefined);
  }, []);

  return { view, retry, cancel };
};
