import { useState } from "react";

import { MobileAppScope } from "@/apps/MobileAppScope";
import { useMobileAppActions } from "@/apps/mobileAppContext";
import { Button } from "@/components/ui/button";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { mobileAppScopeStates, mobileScopeActions, mobileScopeLongTextKey, mobileScopeProjectName } from "../../../src/ui/mobile-app-scope.states";

function NavigationButton({ id, filesOpen, disabled }: { id: string; filesOpen?: boolean; disabled?: boolean }) {
  const actions = useMobileAppActions();
  const { t } = useI18n();
  return (
    <Button
      data-testid={id}
      variant="ghost"
      disabled={disabled}
      onClick={() => {
        if (filesOpen) actions?.showChat?.();
        else actions?.openFiles();
      }}
    >
      {t(filesOpen ? "layout.mainTab.chat" : "layout.mainTab.files")}
    </Button>
  );
}

function NavigationScope({ id }: { id: string }) {
  const [page, setPage] = useState<"initial" | "files" | "chat">("initial");
  const { t } = useI18n();
  if (page === "chat") {
    return <div data-testid="mobile-app-scope-chat" className="self-stretch text-[14px] leading-5 text-start">{t("layout.mainTab.chat")}</div>;
  }
  const actions = page === "files"
    ? mobileScopeActions({ showChat: () => setPage("chat") })
    : mobileScopeActions({ openFiles: () => setPage("files") });
  return (
    <MobileAppScope actions={actions}>
      <NavigationButton id={id} filesOpen={page === "files"} />
      {page === "files" ? (
        <div data-testid="mobile-app-scope-files" className="self-stretch text-[14px] leading-5 text-start">{t("layout.mainTab.files")}</div>
      ) : null}
    </MobileAppScope>
  );
}

function Cases() {
  const { t } = useI18n();
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      {mobileAppScopeStates.map(({ id, width, minHeight, direction, child }) => (
        <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width, minHeight, display: "flex", flexDirection: "column", alignItems: "flex-start" }}>
          {child === "action" ? <NavigationScope id={id} /> : (
            <MobileAppScope actions={mobileScopeActions()}>
              {child === "disabled" ? <NavigationButton id={id} disabled /> : null}
              {child === "disabled" || child === "empty" ? null : (
                <div data-testid={id} className="self-stretch text-[14px] leading-5 text-start">
                  {child === "project" ? mobileScopeProjectName : t(child === "long" ? mobileScopeLongTextKey : "layout.mainTab.chat")}
                </div>
              )}
            </MobileAppScope>
          )}
        </div>
      ))}
    </div>
  );
}

export function MobileAppScopeFixture() {
  return (
    <I18nProvider>
      <Cases />
    </I18nProvider>
  );
}
