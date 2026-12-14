import { host, platform, signal, Text, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { ReceivedPageCard } from "../../src/ui/received-page-card";
import { receivedPageCardColumns, receivedPageCardLocale } from "../../src/ui/received-page-card.states";
import { probe } from "../probe";

export function ReceivedPageCardFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const ready = signal(false);
  const openedTitle = signal("");
  void showLocale(receivedPageCardLocale).then((applied) => ready.set(applied));

  const openReceivedPage = (receivedId: string, title: string) => {
    probe(`open:${receivedId}:${title}`)();
    openedTitle.set(title);
  };

  return () => ready() ? (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      <View class="flex-row items-start gap-3">
        {receivedPageCardColumns.map((column) => (
          <View class="items-start gap-3">
            {column.map(({ id, width, direction, props }) => (
              <View testID={`${id}-frame`} style={{ width, direction }}>
                <ReceivedPageCard {...props} testID={id} openReceivedPage={openReceivedPage} />
              </View>
            ))}
          </View>
        ))}
      </View>
      {openedTitle() ? (
        <Text testID="received-page-card-opened-title" class="text-[12px] leading-[16px]">{openedTitle()}</Text>
      ) : null}
    </View>
  ) : null;
}
