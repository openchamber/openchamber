import { host, signal, Text, View } from "nsh";

import { showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { DiffViewToolbar } from "../../src/ui/diff-view-toolbar";
import {
  diffToolbarProps,
  diffToolbarReviewCompact,
  diffToolbarRows,
  diffViewToolbarLocale,
  diffViewToolbarPath,
  diffViewToolbarReviewKey,
} from "../../src/ui/diff-view-toolbar.states";
import { Icon } from "../../src/ui/icon";
import { probe } from "../probe";

export function DiffViewToolbarFixture() {
  const ready = signal(false);
  void showLocale(diffViewToolbarLocale).then((loaded) => ready.set(loaded));
  const rows = diffToolbarRows(String(host.params.state ?? ""));

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {ready() ? rows.map((row) => (
        <View class="flex-row gap-3">
          {row.map((state) => {
            const { id, width, direction, child, fit, inPanelHeader, reviewDisabled } = state;
            const props = diffToolbarProps(state);
            const review = () => t(diffViewToolbarReviewKey);
            const walkthrough = () => t("walkthrough.action.open");
            const record = (action: string) => probe(`${id}:${action}`)();
            return (
              <View class="w-[408px] h-[172px] items-start">
                <View testID={`${id}-frame`} style={{ width, direction: direction ?? "ltr" }} class="flex-row">
                  <DiffViewToolbar
                    testID={id}
                    {...props}
                    inPanelHeader={inPanelHeader}
                    walkthroughMoved={fit === "walkthrough-in-menu"}
                    defaultMenuOpen={host.params.state === id && host.params.popup === "menu"}
                    setDiffWrapLines={(wrap) => record(`wrap:${wrap}`)}
                    setDiffHideWhitespace={(hide) => record(`whitespace:${hide}`)}
                    handleHeaderLayoutChange={(mode) => record(`layout:${mode}`)}
                    openWalkthrough={() => record("walkthrough")}
                  >
                    {child === "fit-example" ? (
                      <Text testID={`${id}-path`} class="w-[150px] shrink-0 truncate text-[13.5px] leading-[20px]">{diffViewToolbarPath}</Text>
                    ) : null}
                    {child ? (
                      <Button testID={`${id}-review`} size="sm" variant="outline" accessibilityLabel={review()} disabled={reviewDisabled}
                        class={diffToolbarReviewCompact(state) ? "px-1.5" : "px-2"} onPress={() => record("review")}
                      >
                        <Icon name="check" />
                        {diffToolbarReviewCompact(state) ? null : <Text>{review()}</Text>}
                      </Button>
                    ) : null}
                    {props.showWalkthroughButton && child === "fit-example" && fit !== "walkthrough-in-menu" ? (
                      <Button testID={`${id}-walkthrough-inline`} size="sm" variant="outline" accessibilityLabel={walkthrough()}
                        class={fit ? "px-1.5" : "px-2"} onPress={() => record("walkthrough")}
                      >
                        <Icon name="route" />
                        {fit ? null : <Text>{walkthrough()}</Text>}
                      </Button>
                    ) : null}
                  </DiffViewToolbar>
                </View>
              </View>
            );
          })}
        </View>
      )) : null}
    </View>
  );
}
