import { effect, signal, Text, View, windowSize } from "nsh";

import { SIDEBAR_SECTION_NAME_MAX } from "@/lib/sidebarSections";
import type { SidebarPinList } from "@/lib/sidebarSections";

import { direction, t } from "../lib/i18n";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { FOCUS_FILL } from "./focus";
import { Input, InputEscapeAction } from "./input/input";

export type NewPinListDialogProps = {
  pinListRequest?: { pin: (listId: string) => void } | null;
  closePinListRequest?: () => void;
  createPinListWithSection?: (name: string) => SidebarPinList | null;
  sheet?: boolean;
  testID?: string;
};

export function NewPinListDialog(props: NewPinListDialogProps) {
  const name = signal("");
  effect(() => {
    if (props.pinListRequest) name.set("");
  });

  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const close = () => {
    if (props.pinListRequest) props.closePinListRequest?.();
  };
  const changeName = (value: string) => {
    if (value.length <= SIDEBAR_SECTION_NAME_MAX) name.set(value);
    else if (value.startsWith(name())) name.set(value.slice(0, SIDEBAR_SECTION_NAME_MAX));
  };
  const submit = () => {
    const request = props.pinListRequest;
    const trimmed = name().trim();
    if (!request || !trimmed) return;
    const list = props.createPinListWithSection?.(trimmed);
    close();
    if (list) request.pin(list.id);
  };
  const label = () => t("sessions.sidebar.pinTo.newListName");

  return (
    <Dialog open={props.pinListRequest != null} onOpenChange={(open) => { if (!open) close(); }}>
      <DialogContent
        testID={props.testID}
        backdropTestID={id("backdrop")}
        class={props.sheet ? "max-w-lg" : "max-w-sm"}
        sheet={props.sheet}
        layerStyle={{ direction: direction() }}
      >
        <DialogHeader testID={id("header")}>
          <DialogTitle testID={id("title")}>{t("sessions.sidebar.pinTo.newListTitle")}</DialogTitle>
          <DialogDescription testID={id("description")}>{t("sessions.sidebar.pinTo.newListDescription")}</DialogDescription>
        </DialogHeader>
        <View testID={id("form")} class="gap-1.5">
          <Text testID={id("label")} class="text-[13.5px] leading-[20px] font-medium text-foreground">{label()}</Text>
          <InputEscapeAction.Provider value={close}>
            <Input
              testID={id("name")}
              value={name()}
              onChange={changeName}
              onSubmit={submit}
              label={label()}
              placeholder={t("sessions.sidebar.pinTo.newListPlaceholder")}
              inputClass={windowSize().width >= 768 ? "text-[13.5px]" : undefined}
              autoFocus
            />
          </InputEscapeAction.Provider>
        </View>
        <DialogFooter testID={id("footer")}>
          <Button
            testID={id("cancel")}
            variant="outline"
            class={FOCUS_FILL}
            onPress={close}
            label={t("sessions.sidebar.sections.cancel")}
          />
          <Button
            testID={id("create")}
            class={FOCUS_FILL}
            onPress={submit}
            disabled={!name().trim()}
            label={t("sessions.sidebar.pinTo.newListCreate")}
          />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
