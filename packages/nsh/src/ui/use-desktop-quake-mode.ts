import { cleanup, effect, signal } from "nsh";

import type { DesktopQuakeMode } from "@/components/sections/openchamber/useDesktopQuakeMode";
import { UNASSIGNED_SHORTCUT } from "@/lib/shortcuts/combo";

import { getDesktopQuakeMode, setDesktopQuakeModeEnabled, setDesktopQuakeModeHeight, setDesktopQuakeModeShortcut, type DesktopQuakeStatus } from "../app/settings-pages/desktop-bridge";
import { t } from "../lib/i18n";

export function useDesktopQuakeMode(isLocalDesktop: () => boolean, setError: (message: string | null) => void): () => DesktopQuakeMode {
  const status = signal<DesktopQuakeStatus | null>(null);
  const isSaving = signal(false);

  effect(() => {
    if (!isLocalDesktop()) {
      status.set(null);
      return;
    }
    let cancelled = false;
    void getDesktopQuakeMode().then((next) => {
      if (!cancelled) status.set(next);
    });
    cleanup(() => {
      cancelled = true;
    });
  });

  const supported = () => status()?.supported === true;

  const save = async (write: () => Promise<DesktopQuakeStatus | null>): Promise<DesktopQuakeStatus | null> => {
    if (!supported() || isSaving()) return null;
    isSaving.set(true);
    setError(null);
    try {
      const next = await write();
      if (!next?.supported) {
        throw new Error(t("settings.openchamber.desktopNetwork.error.quakeModeSaveFailed"));
      }
      status.set(next);
      return next;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("settings.openchamber.desktopNetwork.error.quakeModeSaveFailed"));
      return null;
    } finally {
      isSaving.set(false);
    }
  };

  const setEnabled = (enabled: boolean) => {
    void save(() => setDesktopQuakeModeEnabled(enabled));
  };

  const saveShortcut = async (combo: string | null): Promise<boolean> => {
    const next = await save(() => setDesktopQuakeModeShortcut(combo));
    if (!next) return false;
    if (next.error === "unsupported-combo") {
      setError(t("settings.openchamber.desktopNetwork.error.quakeModeShortcutUnsupported"));
      return false;
    }
    return true;
  };

  const setHeight = (heightFraction: number) => {
    void save(() => setDesktopQuakeModeHeight(heightFraction));
  };

  const release = () => {
    void setDesktopQuakeModeShortcut(UNASSIGNED_SHORTCUT).then((next) => {
      if (next) status.set(next);
    });
  };

  return (): DesktopQuakeMode => ({
    supported: supported(),
    enabled: status()?.enabled === true,
    combo: status()?.combo ?? null,
    storedCombo: status()?.storedCombo ?? null,
    active: status()?.active === true,
    heightFraction: status()?.heightFraction ?? 1,
    isSaving: isSaving(),
    setEnabled,
    saveShortcut,
    setHeight,
    release,
  });
}
