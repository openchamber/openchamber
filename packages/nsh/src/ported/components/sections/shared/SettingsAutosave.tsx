import React from "react";

import { captureRuntimeInstance } from "@/lib/runtime-switch";

import { t } from "../../../../lib/i18n";
import { toast } from "../../../../ui/toast";

export type AutosaveResult =
  | { ok: true; changed: boolean }
  | { ok: false; reason: string };

export const AUTOSAVE_UNCHANGED: AutosaveResult = { ok: true, changed: false };
export const AUTOSAVE_SAVED: AutosaveResult = { ok: true, changed: true };
export const autosaveFailed = (reason: string): AutosaveResult => ({ ok: false, reason });

export interface Autosave {
  requestSave: () => void;
  onBlurCapture: () => void;
}

type SaveRoutine = () => Promise<AutosaveResult>;

export const useAutosave = (save: SaveRoutine, scope?: string): Autosave => {
  const saveRef = React.useRef(save);
  saveRef.current = save;
  const scopeRef = React.useRef(scope);
  scopeRef.current = scope;
  const inFlightRef = React.useRef(false);
  const followUpsRef = React.useRef(new Map<string | undefined, SaveRoutine>());
  const mountedRef = React.useRef(false);

  const drain = React.useCallback(async () => {
    inFlightRef.current = true;
    const followUps = followUpsRef.current;
    try {
      let currentScope = scopeRef.current;
      let run = saveRef.current;
      while (true) {
        let result: AutosaveResult;
        try {
          result = await run();
        } catch (error) {
          result = { ok: false, reason: error instanceof Error ? error.message : String(error) };
        }
        if (!mountedRef.current) return;
        const superseded = followUps.has(currentScope);
        if (!result.ok && !superseded) {
          toast.error(t("settings.common.status.saveFailedReason", { reason: result.reason }));
        }
        const next = followUps.entries().next();
        if (next.done) return;
        const [nextScope, routine] = next.value;
        followUps.delete(nextScope);
        currentScope = nextScope;
        run = routine;
      }
    } finally {
      inFlightRef.current = false;
    }
  }, []);

  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const requestSave = React.useCallback(() => {
    if (!mountedRef.current) return;
    if (inFlightRef.current) {
      const run = saveRef.current;
      const runtimeActive = captureRuntimeInstance();
      followUpsRef.current.set(scopeRef.current, async () => runtimeActive() ? run() : AUTOSAVE_UNCHANGED);
      return;
    }
    void drain();
  }, [drain]);

  return { requestSave, onBlurCapture: requestSave };
};
