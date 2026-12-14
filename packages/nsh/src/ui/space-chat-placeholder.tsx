import { Text, View } from "nsh";

import type { SpaceEntry } from "@/lib/spaces/spaces-api";
import type { SpaceAction, SpaceActionState } from "@/lib/spaces/spaces-store";

import { t } from "../lib/i18n";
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
  const spaceId = () => props.spaceId ?? null;
  const stopped = () => props.entry?.state === "exited";
  const offersStart = () => stopped() && props.action === undefined && (props.spaceMenuActions ?? []).includes("start");
  return (
    <If when={spaceId() && props.entry}>
      <View testID={props.testID} class="min-h-0 flex-1 items-center justify-center px-6">
        <View class="max-w-sm flex-col items-center">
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
                  if (current) void props.runSpaceAction?.(current, "start");
                }}
              />
            </>
          ) : (
            <SpaceStatusLines
              testID={id("status")}
              spaceId={spaceId() ?? ""}
              className="mt-3 items-center text-start"
              hideStopped={stopped() && props.action === undefined}
            />
          )}
        </View>
      </View>
    </If>
  );
}
