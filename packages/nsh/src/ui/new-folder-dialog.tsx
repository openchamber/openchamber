import { batch, effect, signal, Text, View } from "nsh";

import { SIDEBAR_SECTION_NAME_MAX } from "@/lib/sidebarSections";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { Input, InputEscapeAction } from "./input/input";

type NewFolderRequest = {
  projectLabel: string | null;
  create: (name: string) => void;
};

export type NewFolderDialogProps = {
  request?: NewFolderRequest | null;
  closeNewFolderRequest?: () => void;
  sheet?: boolean;
  testID?: string;
};

function limitFolderNameEdit(previous: string, next: string) {
  if (next.length <= SIDEBAR_SECTION_NAME_MAX) return next;

  let start = 0;
  while (start < previous.length && previous[start] === next[start]) start++;
  let suffix = 0;
  while (suffix < previous.length - start && previous.at(-1 - suffix) === next.at(-1 - suffix)) suffix++;

  return next.slice(0, SIDEBAR_SECTION_NAME_MAX - suffix) + previous.slice(previous.length - suffix);
}

export function NewFolderDialog(props: NewFolderDialogProps) {
  const name = signal("");
  const request = signal<NewFolderRequest | null>(null);
  effect(() => {
    const next = props.request ?? null;
    batch(() => {
      name.set("");
      request.set(next);
    });
  });

  const close = () => {
    if (!request()) return;
    request.set(null);
    props.closeNewFolderRequest?.();
  };
  const submit = () => {
    const active = request();
    const trimmed = name().trim();
    if (!active || !trimmed) return;
    close();
    active.create(trimmed);
  };
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const fieldLabel = () => t("sessions.sidebar.pinTo.newListName");
  const projectLabel = () => request()?.projectLabel;

  return (
    <Dialog open={request() !== null} onOpenChange={(open) => { if (!open) close(); }}>
      <DialogContent
        testID={props.testID}
        backdropTestID={id("backdrop")}
        class={props.sheet ? "max-w-lg" : "max-w-sm"}
        sheet={props.sheet}
        accessibilityLabel={t("sessions.sidebar.folders.newFolderTitle")}
        accessibilityDescription={projectLabel() || undefined}
      >
        <DialogHeader testID={id("header")}>
          <DialogTitle testID={id("title")}>{t("sessions.sidebar.folders.newFolderTitle")}</DialogTitle>
          {projectLabel() ? <DialogDescription testID={id("project")}>{projectLabel() ?? ""}</DialogDescription> : null}
        </DialogHeader>
        <View testID={id("form")} class="flex-col gap-1.5">
          <Text class="text-[13.5px] leading-[20px] font-medium text-foreground text-start">{fieldLabel()}</Text>
          <InputEscapeAction.Provider value={close}>
            <Input
              testID={id("input")}
              label={fieldLabel()}
              value={name()}
              onChange={(next) => name.set(limitFolderNameEdit(name(), next))}
              onSubmit={submit}
              placeholder={t("sessions.sidebar.pinTo.newListPlaceholder")}
              inputClass="md:text-[13.5px]"
              autoFocus
            />
          </InputEscapeAction.Provider>
        </View>
        <DialogFooter testID={id("footer")}>
          <Button
            testID={id("cancel")}
            variant="outline"
            onPress={close}
            label={t("sessions.sidebar.sections.cancel")}
          />
          <Button
            testID={id("create")}
            onPress={submit}
            disabled={!name().trim()}
            label={t("sessions.sidebar.folders.newFolderCreate")}
          />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
