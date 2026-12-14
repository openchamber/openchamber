import { host, platform, signal, Text, View } from "nsh";

import { t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { MobileAppScope, useMobileAppActions } from "../../src/ui/mobile-app-scope";
import { mobileAppScopeStates, mobileScopeActions, mobileScopeLongTextKey, mobileScopeProjectName } from "../../src/ui/mobile-app-scope.states";
import { probe } from "../probe";

function NavigationButton(props: { id: string; filesOpen?: boolean; disabled?: boolean }) {
  const actions = useMobileAppActions();
  return (
    <Button
      testID={props.id}
      variant="ghost"
      disabled={props.disabled}
      label={t(props.filesOpen ? "layout.mainTab.chat" : "layout.mainTab.files")}
      onPress={() => {
        if (props.filesOpen) actions()?.showChat?.();
        else actions()?.openFiles();
      }}
    />
  );
}

function NavigationScope(props: { id: string }) {
  const page = signal<"initial" | "files" | "chat">("initial");
  const initialActions = mobileScopeActions({
    openFiles: () => {
      probe("openFiles")();
      page.set("files");
    },
  });
  const filesActions = mobileScopeActions({
    showChat: () => {
      probe("showChat")();
      page.set("chat");
    },
  });
  const mountTrackerItemRequests = () => {
    probe("tracker:mount")();
    return probe("tracker:dispose");
  };
  return (
    <If when={page() !== "chat"} else={
      <Text testID="mobile-app-scope-chat" class="self-stretch text-[14px] leading-5 text-start">{t("layout.mainTab.chat")}</Text>
    }>
      <MobileAppScope actions={page() === "files" ? filesActions : initialActions} mountTrackerItemRequests={mountTrackerItemRequests}>
        <NavigationButton id={props.id} filesOpen={page() === "files"} />
        <If when={page() === "files"}>
          <Text testID="mobile-app-scope-files" class="self-stretch text-[14px] leading-5 text-start">{t("layout.mainTab.files")}</Text>
        </If>
      </MobileAppScope>
    </If>
  );
}

export function MobileAppScopeFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {mobileAppScopeStates.map(({ id, width, minHeight, direction, child }) => (
        <View testID={`${id}-frame`} class="items-start" style={{ width, minHeight, direction }}>
          {child === "action" ? <NavigationScope id={id} /> : (
            <MobileAppScope actions={mobileScopeActions({ openFiles: probe(`press:${id}`) })}>
              {child === "disabled" ? <NavigationButton id={id} disabled /> : null}
              {child === "empty" || child === "disabled" ? null : (
                <Text testID={id} class="self-stretch text-[14px] leading-5 text-start">
                  {child === "project" ? mobileScopeProjectName : t(child === "long" ? mobileScopeLongTextKey : "layout.mainTab.chat")}
                </Text>
              )}
            </MobileAppScope>
          )}
        </View>
      ))}
    </View>
  );
}
