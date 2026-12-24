import { Text, View } from "nsh";

import { spaceIdOfLocation } from "@/lib/locations/location";
import { runSpaceAction, spaceMenuActionsOf } from "@/lib/spaces/space-repair";
import type { SpaceEntry } from "@/lib/spaces/spaces-api";
import { useSpacesStore } from "@/lib/spaces/spaces-store";
import type { SpaceAction, SpaceActionState } from "@/lib/spaces/spaces-store";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { Button } from "./button";
import { Icon } from "./icon";
import { SpaceStatusLines } from "./space-status";

export type SpaceChatPlaceholderProps = {
  directory: string;
  spaceId?: string | null;
  entry?: SpaceEntry;
  action?: SpaceActionState;
  spaceMenuActions?: readonly SpaceAction[];
  runSpaceAction?: (spaceId: string, action: SpaceAction) => Promise<void>;
  testID?: string;
};

export function SpaceChatPlaceholder(props: SpaceChatPlaceholderProps) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const spaceId = () => props.spaceId === undefined ? spaceIdOfLocation(props.directory) : props.spaceId;
  const storedEntry = select(useSpacesStore, (state) => state.journey?.get(spaceId() ?? ""));
  const storedAction = select(useSpacesStore, (state) => state.actions.get(spaceId() ?? ""));
  const entry = () => props.entry ?? storedEntry();
  const action = () => props.action ?? storedAction();
  const stopped = () => entry()?.state === "exited";
  const offersStart = () => stopped() && action() === undefined && (props.spaceMenuActions ?? spaceMenuActionsOf(entry())).includes("start");
  return (
    <If when={spaceId() && entry()}>
      <View testID={props.testID} class="min-h-0 flex-1 items-center justify-center px-6">
        <View class="w-full max-w-sm flex-col items-center">
          <View testID={id("icon")} class="mb-3 size-9 items-center justify-center rounded-full bg-muted-foreground/10 text-muted-foreground">
            <Icon name="instance" class="size-4" />
          </View>
          <Text testID={id("title")} class="text-center text-[13.5px] leading-[20px] font-medium text-foreground">
            {t(stopped() ? "spaces.chat.stopped.title" : "spaces.chat.unavailable.title")}
          </Text>
          {offersStart() ? (
            <>
              <Text testID={id("description")} class="mt-1 text-center text-[12.5px] leading-[18px] text-muted-foreground">{t("spaces.chat.stopped.description")}</Text>
              <Button
                testID={id("start")}
                variant="outline"
                size="sm"
                class="mt-4"
                label={t("spaces.actions.start")}
                onPress={() => {
                  const current = spaceId();
                  if (current) void (props.runSpaceAction ?? runSpaceAction)(current, "start");
                }}
              />
            </>
          ) : (
            <View class="w-full flex-row justify-center">
              <SpaceStatusLines
                testID={id("status")}
                spaceId={spaceId() ?? ""}
                className="mt-3 min-w-0 shrink text-start"
                centered
                hideStopped={stopped() && action() === undefined}
              />
            </View>
          )}
        </View>
      </View>
    </If>
  );
}
