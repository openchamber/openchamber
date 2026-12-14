import { useConfigStore } from "@/stores/useConfigStore";

import { isDictationCaptureSupported } from "../../lib/dictation/capture-support";
import { select } from "../../state/bind";

export type ComposerDictationTrigger = {
  footer: () => {
    dictationSupported: boolean;
    dictationShortcut: string;
    dictationProps: { supported: boolean; readonly dictationEnabled: boolean; dictationShortcut: string };
  };
  pill: () => { dictationSupported: boolean; dictationShortcut: string };
};

export function createComposerDictationTrigger(options: { isVSCode: boolean; shortcut: () => string }): ComposerDictationTrigger {
  const enabled = select(useConfigStore, (state) => state.dictationEnabled);
  const supported = !options.isVSCode && isDictationCaptureSupported();
  return {
    footer: () => ({
      dictationSupported: supported,
      dictationShortcut: options.shortcut(),
      dictationProps: {
        supported,
        get dictationEnabled() {
          return enabled();
        },
        dictationShortcut: options.shortcut(),
      },
    }),
    pill: () => ({ dictationSupported: supported, dictationShortcut: options.shortcut() }),
  };
}
