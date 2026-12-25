import { Image, platform, Text, View, windowSize } from "nsh";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { icons } from "./icons";
import { Icon } from "./icon";
import { Tooltip, TooltipContent } from "./tooltip";
import { useFolderGoneMove } from "./use-folder-gone-move";
import type { FolderGoneMoveHost } from "./use-folder-gone-move";

export type FolderGoneMoveButtonProps = {
  sessionId: string | null;
  directory: string;
  busy: boolean;
  moveHost?: FolderGoneMoveHost;
  testID?: string;
};

export type SessionFolderMissingRowProps = FolderGoneMoveButtonProps & {
  sessionId: string;
  directoryName?: string;
  machineName?: string | null;
  touch?: boolean;
};

export function FolderGoneMoveButton(props: FolderGoneMoveButtonProps) {
  const move = useFolderGoneMove(props.sessionId, props.directory, props.moveHost);
  return (
    <>
      {move.run ? (
        <Tooltip triggerClass="shrink-0" triggerTestID={props.testID ? `${props.testID}-trigger` : undefined} side="top" sideOffset={6}
          content={<Text>{t(props.busy ? "sessions.sidebar.session.moveToWorktree.tooltipBusy" : "contextTooltips.chat.moveSession")}</Text>}>
          <Button testID={props.testID} variant="ghost" size="sm" disabled={move.moving || props.busy}
            onPress={() => { if (!props.busy) move.run?.(); }} class="-my-1.5 shrink-0 text-primary-base/80 hover:bg-transparent hover:text-primary-base">
            {move.moving ? <Icon name="loader-4" class="size-3 animate-spin" accessibilityElementsHidden /> : null}
            <Text>{move.label}</Text>
          </Button>
        </Tooltip>
      ) : null}
      {move.dialog}
    </>
  );
}

export function SessionFolderMissingRow(props: SessionFolderMissingRowProps) {
  const touch = () => props.touch ?? (platform.idiom === "phone" || platform.idiom === "pad");
  const remote = () => props.moveHost?.nodeId === undefined ? props.directory.startsWith("/nodes/") : props.moveHost.nodeId !== null;
  const name = () => props.directoryName ?? (props.directory.split(/[\\/]/).filter(Boolean).at(-1) || "/");
  return (
    <View testID={props.testID} role="group" class={`flex-row min-w-0 items-center gap-2 border-b border-edge ps-3 pe-1.5 ${touch() && windowSize().width <= 1024 ? "h-10" : "h-8"}`}>
      <Image src={icons.alert} class="size-3.5 shrink-0 tint-current text-status-warning" accessibilityElementsHidden />
      <Text testID={props.testID ? `${props.testID}-text` : undefined}
        class="min-w-0 flex-1 truncate text-sm text-muted-foreground" tooltip={<TooltipContent><Text>{props.directory}</Text></TooltipContent>}>
        {remote() ? t("chat.folderMissing.textOnMachine", { name: name(), machine: props.machineName || t("sessions.sidebar.group.machine") })
          : t("chat.folderMissing.text", { name: name() })}
      </Text>
      <FolderGoneMoveButton {...props} testID={props.testID ? `${props.testID}-action` : undefined} />
    </View>
  );
}
