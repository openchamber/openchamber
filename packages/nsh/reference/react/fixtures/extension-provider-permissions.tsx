import { ExtensionProviderPermissions } from "@/components/sections/extensions/ExtensionProviderPermissions";
import { formatMessage, I18nProvider, useI18n } from "@/lib/i18n";
import { dict as french } from "@/lib/i18n/messages/fr";
import { I18nContext } from "@/lib/i18n/react-context";

import { extensionProviderPermissionsStates } from "../../../src/ui/extension-provider-permissions.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id, props: { guest } } of extensionProviderPermissionsStates) {
    const frame = root.querySelector(`[data-testid="${id}"]`);
    const paragraphs = frame?.querySelectorAll(":scope > p");
    if (guest.quota) paragraphs?.[0]?.setAttribute("data-testid", `${id}-quota`);
    if (guest.capabilities.requested.includes("opencode")) {
      paragraphs?.[guest.quota ? 1 : 0]?.setAttribute("data-testid", `${id}-opencode`);
    }
    frame?.querySelector(":scope > div > p:first-child")?.setAttribute("data-testid", `${id}-accounts`);
    frame?.querySelector(":scope > div > p:last-child")?.setAttribute("data-testid", `${id}-accounts-detail`);
  }
}

function Frames() {
  const i18n = useI18n();
  return (
    <div lang="fr" className="flex flex-col items-start gap-3 p-4">
      <Tagger apply={tag} />
      {extensionProviderPermissionsStates.map(({ id, width, direction, props }) => (
        <I18nContext.Provider key={id} value={{
          ...i18n,
          locale: "fr",
          direction,
          t: (key, params) => formatMessage(french, key, params),
        }}>
          <div dir={direction} data-testid={id} className="flex flex-col gap-3" style={{ width, minHeight: 1 }}>
            <ExtensionProviderPermissions {...props} />
          </div>
        </I18nContext.Provider>
      ))}
    </div>
  );
}

export function ExtensionProviderPermissionsFixture() {
  return <I18nProvider><Frames /></I18nProvider>;
}
