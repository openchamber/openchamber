import { View } from "nsh";

import { label, showLocale, translate } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { SessionReportBlock, SessionNoticeBlock } from "../../src/ui/session-notice-block";
import { noticeStates, reportStates } from "../../src/ui/session-notice-block.states";
import { probe } from "../probe";

export function SessionReportBlockFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-2 bg-background p-4 text-foreground">
      <Button testID="notice-uk" label={label("uk")} onPress={() => void showLocale("uk")} />
      <View class="flex-row items-start gap-3">
        <View class="gap-1">
          {noticeStates.map((state) => (
            <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
              <SessionNoticeBlock
                testID={state.id}
                notice={state.notice}
                line={state.line(translate)}
                blockId={state.id}
                openChatLink={(url) => probe(`chat-link:${url}`)()}
                openExternal={(url) => probe(`browser-link:${url}`)()}
              />
            </View>
          ))}
        </View>
        <View class="gap-1" style={{ width: 380 }}>
          {reportStates.map((state) => (
            <View testID={`${state.id}-frame`}>
              <SessionReportBlock testID={state.id} report={state.report} wake={state.wake?.(translate)} blockId={state.id}
                openSession={(id, directory) => probe(`open-session:${id}:${directory}`)()}
              />
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}
