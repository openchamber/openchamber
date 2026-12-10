import { List, Storage, Text, View } from "nsh";

export const SELECTION_KEY = "__selection__";

const rows = Array.from({ length: 400 }, (_, index) => ({
  key: `m${index}`,
  text: `Message ${index}: withRetry stops as soon as the request is cancelled, and the pause between retries ends with it.`,
}));

export function SelectionFixture() {
  return (
    <View testID="fixture" class="w-full flex-1 bg-background">
      <View
        selectable
        class="flex-1"
        onSelectionChange={(event) =>
          void Storage.setItem(
            SELECTION_KEY,
            JSON.stringify({ text: event.text, anchor: event.anchor?.key ?? null, focus: event.focus?.key ?? null }),
          )
        }
      >
        <List testID="messages" each={rows} keyExtractor={(row) => row.key} class="flex-1" contentClass="gap-3 px-6 py-4">
          {(row) => (
            <Text testID={row().key} class="text-[14px] leading-[23px] text-foreground select-text">
              {row().text}
            </Text>
          )}
        </List>
      </View>
    </View>
  );
}
