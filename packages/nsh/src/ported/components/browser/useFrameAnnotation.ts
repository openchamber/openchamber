import { useEffect, useMemo, useRef, useState } from "react";
import type { BrowserAnnotationPayload } from "@/lib/browser/contract";

import { t } from "../../../lib/i18n";
import { toast } from "../../../ui/toast";

const BRIDGE_PROBE_TIMEOUT_MS = 1500;
type AnnotationResult = { payload: BrowserAnnotationPayload; screenshot: File | null };

export type FrameAnnotationSession = {
  probe: (timeoutMs: number) => Promise<boolean>;
  focus: () => void;
  run: () => Promise<AnnotationResult | null>;
  cancel: () => void;
  dispose: () => void;
};

type FrameAnnotationInput = {
  pageKey: string;
  directory: string;
  intro: string;
  describePage: (payload: BrowserAnnotationPayload) => BrowserAnnotationPayload;
  hasFrame: () => boolean;
  canAnnotate: () => boolean;
  createSession: () => FrameAnnotationSession;
  attachAnnotation: (result: AnnotationResult, directory: string, intro: string) => Promise<void>;
};

export function createFrameAnnotation(
  readInput: () => FrameAnnotationInput,
  setAnnotating: (active: boolean) => void,
  report: (reason: "readOnly" | "failed") => void,
) {
  let active: FrameAnnotationSession | null = null;

  function stop() {
    const session = active;
    active = null;
    if (!session) return;
    setAnnotating(false);
    try {
      session.cancel();
    } finally {
      session.dispose();
    }
  }

  async function toggle() {
    if (active) {
      stop();
      return;
    }
    const input = readInput();
    if (!input.hasFrame()) return;
    if (!input.canAnnotate()) {
      report("readOnly");
      return;
    }

    let session: FrameAnnotationSession | undefined;
    const isCurrent = () => active === session && readInput().pageKey === input.pageKey;
    try {
      session = input.createSession();
      active = session;
      setAnnotating(true);
      const ready = await session.probe(BRIDGE_PROBE_TIMEOUT_MS);
      if (!isCurrent()) return;
      if (!ready) throw new Error("Page bridge did not answer");
      session.focus();
      const result = await session.run();
      if (isCurrent() && result) {
        await input.attachAnnotation({ ...result, payload: input.describePage(result.payload) }, input.directory, input.intro);
      }
    } catch {
      if (!session || isCurrent()) report("failed");
    } finally {
      if (session && active === session) {
        active = null;
        setAnnotating(false);
        session.dispose();
      }
    }
  }

  return {
    stop,
    toggle,
    handleEscape(composing: boolean): boolean {
      if (!active || composing) return false;
      stop();
      return true;
    },
  };
}

export function useFrameAnnotation(input: FrameAnnotationInput) {
  const latest = useRef(input);
  latest.current = input;
  const [isAnnotating, setAnnotating] = useState(false);
  const actions = useMemo(() => createFrameAnnotation(() => latest.current, setAnnotating, (reason) => {
    toast.error(reason === "readOnly" ? t("contextPanel.browser.annotate.readOnly") : t("contextPanel.browser.annotate.failed"));
  }), []);
  useEffect(() => actions.stop, [actions, input.pageKey]);
  return { isAnnotating, toggle: actions.toggle, handleEscape: actions.handleEscape };
}
