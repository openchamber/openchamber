import { useCallback, useEffect, useMemo, useRef } from "../../../state/hooks/react";

const AGENT_SETTLE_MS = 1_000;

type FocusTarget = {
  isAttached: () => boolean;
  focus: () => void;
  blur: () => void;
};

type StageGeometry = { left: number; width: number; viewportWidth: number; visible: boolean };

type FocusHost = {
  activeTarget: () => FocusTarget | null;
  onFocusChange: (listener: () => void) => () => void;
  onWindowBlur: (listener: () => void) => () => void;
};

type FocusScope = {
  actions: number;
  holds: number;
  settleUntil: number;
  previous: FocusTarget | null;
  connected: boolean;
};

export const isStageShown = ({ left, width, viewportWidth, visible }: StageGeometry): boolean =>
  visible && width > 0 && left >= 0 && left + width <= viewportWidth;

export const deepActiveElement = (host: FocusHost): FocusTarget | null => host.activeTarget();

export type HoldPageFocus = () => () => void;

export function useWebviewFocusGuard(
  webview: FocusTarget | null,
  stageRef: { current: StageGeometry | null },
  host: FocusHost,
) {
  const scope = useMemo<FocusScope>(() => ({
    actions: 0, holds: 0, settleUntil: 0, previous: null, connected: false,
  }), [host, webview]);
  const current = useRef(scope);
  current.current = scope;

  const giveFocusBack = useCallback(() => {
    if (!webview || !scope.connected || current.current !== scope || deepActiveElement(host) !== webview) return;
    const target = scope.previous;
    if (target?.isAttached()) target.focus();
    else webview.blur();
  }, [host, scope, webview]);

  useEffect(() => {
    if (!webview) return;
    scope.connected = true;
    const active = deepActiveElement(host);
    if (active !== webview) scope.previous = active;

    const guard = () => {
      if (deepActiveElement(host) !== webview || scope.holds > 0) return;
      const agentDriving = scope.actions > 0 || Date.now() < scope.settleUntil;
      const stage = stageRef.current;
      if (!agentDriving && stage && isStageShown(stage)) return;
      giveFocusBack();
    };
    const stopFocus = host.onFocusChange(() => {
      const next = deepActiveElement(host);
      if (next === webview) guard();
      else if (next) scope.previous = next;
    });
    let pending: ReturnType<typeof setTimeout> | undefined;
    const stopBlur = host.onWindowBlur(() => {
      clearTimeout(pending);
      pending = setTimeout(guard, 0);
    });
    return () => {
      scope.connected = false;
      clearTimeout(pending);
      stopFocus();
      stopBlur();
    };
  }, [giveFocusBack, host, scope, stageRef, webview]);

  return useCallback(async <T,>(run: (holdPageFocus: HoldPageFocus) => Promise<T>): Promise<T> => {
    const pageHasFocus = () => webview !== null && deepActiveElement(host) === webview;
    let userWasInPage = pageHasFocus();
    let holding = false;
    const releasePageFocus = () => {
      if (!holding) return;
      holding = false;
      scope.holds -= 1;
      scope.settleUntil = Date.now() + AGENT_SETTLE_MS;
      if (!userWasInPage && scope.holds === 0) giveFocusBack();
    };
    scope.actions += 1;
    try {
      return await run(() => {
        if (!holding) {
          userWasInPage = pageHasFocus();
          holding = true;
          scope.holds += 1;
        }
        return releasePageFocus;
      });
    } finally {
      scope.actions -= 1;
      scope.settleUntil = Date.now() + AGENT_SETTLE_MS;
      releasePageFocus();
      if (!userWasInPage && scope.holds === 0) giveFocusBack();
    }
  }, [giveFocusBack, host, scope, webview]);
}
