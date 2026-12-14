import { Scroll, Text } from "nsh";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { FOCUS_FILL } from "./focus";

export type OperatorChildrenDoneChoice = "finish" | "stop" | "cancel";

export type OperatorChildrenDoneDialogProps = {
  question?: { titles: readonly string[] } | null;
  answerOperatorChildrenDoneQuestion?: (choice: OperatorChildrenDoneChoice) => void;
  canStop?: boolean;
  sheet?: boolean;
  testID?: string;
};

export function OperatorChildrenDoneDialog(props: OperatorChildrenDoneDialogProps = {}) {
  const count = () => props.question?.titles.length ?? 0;
  const single = () => count() === 1;
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const answer = (choice: OperatorChildrenDoneChoice) => {
    if (props.question != null) props.answerOperatorChildrenDoneQuestion?.(choice);
  };

  return (
    <Dialog open={props.question != null} onOpenChange={(open) => { if (!open) answer("cancel"); }}>
      <DialogContent
        testID={props.testID ?? "operator-children-done-dialog"}
        backdropTestID={id("backdrop")}
        class={props.sheet ? "max-w-lg" : "max-w-md"}
        sheet={props.sheet}
      >
        <DialogHeader testID={id("header")}>
          <DialogTitle testID={id("title")}>{t("sessions.operatorChildren.done.title")}</DialogTitle>
          <DialogDescription testID={id("description")}>
            {single() ? t("sessions.operatorChildren.done.descriptionOne") : t("sessions.operatorChildren.done.descriptionMany", { count: count() })}
          </DialogDescription>
        </DialogHeader>
        <Scroll
          testID={id("list")}
          role="list"
          class="max-h-40 shrink rounded-lg bg-surface-muted text-surface-foreground"
          contentClass="gap-1 px-3 py-2"
          style={{ height: Math.min(160, 16 + 18 * count() + 4 * Math.max(0, count() - 1)) }}
          zoomable={false}
        >
          {props.question?.titles.map((title, index) => (
            <Text
              testID={id(`row-${index}`)}
              class="shrink-0 truncate text-[12.5px] leading-[18px]"
              style={{ writingDirection: "auto", numberOfLines: 1 }}
            >
              {title || t("sessions.sidebar.session.untitled")}
            </Text>
          ))}
        </Scroll>
        <DialogFooter testID={id("footer")}>
          <Button
            testID={id("finish")}
            size="sm"
            autoFocus
            variant="outline"
            class="focus-visible:bg-btn-outline-bg-hover"
            onPress={() => answer("finish")}
            label={single() ? t("sessions.operatorChildren.done.finishOne") : t("sessions.operatorChildren.done.finishMany")}
          />
          {props.canStop === false ? null : <Button
            testID={id("stop")}
            size="sm"
            variant="default"
            class={FOCUS_FILL}
            onPress={() => answer("stop")}
            label={single() ? t("sessions.operatorChildren.done.stopOne") : t("sessions.operatorChildren.done.stopMany")}
          />}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
