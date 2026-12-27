import "../../src/host/install";

import { Storage, cleanup, host, mount, signal } from "nsh";

import { createAttachSheet } from "../../src/app/composer/attach-sheet";
import { bridgeI18n } from "../../src/state/i18n-bridge";
import { ATTACH_SHEET_LOG } from "./attach-sheet-keys";

bridgeI18n();

mount(() => {
  const sources = signal<{ provider: string | null }>({ provider: "github" });
  const sheet = createAttachSheet({
    references: {
      repositoryProvider: () => sources().provider,
      openRepositoryPicker: () => { void Storage.setItem(ATTACH_SHEET_LOG, "picker"); },
      trackerPickers: () => [],
      attachGuests: () => [],
      openGuestAttach: () => undefined,
    },
    pickFiles: () => undefined,
    pickPhoto: () => undefined,
    dropFocusReturn: () => undefined,
  });
  cleanup(host.on("same", () => { sources.set({ provider: "github" }); }));
  cleanup(host.on("other", () => { sources.set({ provider: "gitlab" }); }));
  sheet.show();
  return <>{sheet.view()}</>;
});
