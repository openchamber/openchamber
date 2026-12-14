import { host, platform, signal, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { LinkPrompt } from "../../src/ui/link-prompt";
import type { LinkPromptProps } from "../../src/ui/link-prompt";
import { linkPromptCheck, linkPromptColumns, linkPromptLocale } from "../../src/ui/link-prompt.states";
import type { LinkPromptState } from "../../src/ui/link-prompt.states";
import { probe } from "../probe";

function PromptFrame({ state: { id, width, direction, outcome, props } }: { state: LinkPromptState }) {
  const open = signal(true);
  const staleCheck: LinkPromptProps["check"] =
    host.params.staleCheck && id === "link-prompt-shown" && props.link.type === "add-device"
      ? { link: { ...props.link, code: "123455" }, result: { state: "shown", code: "987654" } }
      : undefined;
  const checkCode: LinkPromptProps["checkCode"] = (enrolmentId, code) => {
    probe(`${id}:checkCode:${enrolmentId}:${code}`)();
    return linkPromptCheck(outcome);
  };
  const onConfirm: LinkPromptProps["onConfirm"] = (link) => {
    probe(`${id}:confirm:${link === props.link ? "current" : "unexpected"}`)();
    open.set(false);
  };
  const onDismiss = () => {
    probe(`${id}:cancel`)();
    open.set(false);
  };
  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      {open() ? (
        <LinkPrompt testID={id} {...props} check={staleCheck} checkCode={checkCode} onConfirm={onConfirm} onDismiss={onDismiss} />
      ) : null}
    </View>
  );
}

export function LinkPromptFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  void showLocale(linkPromptLocale);
  return (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground antialiased">
      {locale() === linkPromptLocale ? linkPromptColumns.map((column) => (
        <View class="items-start gap-3">
          {column.map((state) => <PromptFrame state={state} />)}
        </View>
      )) : null}
    </View>
  );
}
