import { colorScheme, host, platform, View } from "nsh";

import { getDefaultTheme } from "@/lib/theme/themes";
import { useUIStore } from "@/stores/useUIStore";

import { MobileCommentComposer } from "../../src/ui/mobile-comment-composer";
import { mobileCommentComposerStates } from "../../src/ui/mobile-comment-composer.states";
import { probe } from "../probe";

export function MobileCommentComposerFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  useUIStore.setState({ isMobile: true, mobileReturnKeySends: host.params.returnKeySends === "true" });

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {mobileCommentComposerStates.map(({ id, width, direction, draft }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <MobileCommentComposer
            testID={id}
            draft={draft}
            theme={getDefaultTheme(colorScheme() === "dark")}
            handlers={{
              onTextChange: (text) => probe(`${id}:text:${text}`)(),
              onCancel: probe(`${id}:cancel`),
              onAttach: probe(`${id}:attach`),
              onDictationInsert: (text) => probe(`${id}:dictationInsert:${text}`)(),
              onDictationInsertAndSend: (text) => probe(`${id}:dictationSend:${text}`)(),
              onEditorFocus: probe(`${id}:focus`),
              onEditorBlur: probe(`${id}:blur`),
              onDictationActiveChange: (active) => probe(`${id}:dictationActive:${active}`)(),
            }}
          />
        </View>
      ))}
    </View>
  );
}
