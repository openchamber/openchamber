import { context, Text, View } from "nsh";
import type { JSX } from "nsh";

export const MenuDisabledReason = context<() => string | null>(() => null);

export function useMenuDisabledReason() {
  return MenuDisabledReason();
}

export function MenuAvailability(props: { reason: string | null; children?: JSX.Element }) {
  return (
    <MenuDisabledReason.Provider value={() => props.reason}>
      {props.reason ? (
        <View class="items-start px-2 py-1">
          <Text class="text-[12.5px] leading-[18px] text-muted-foreground">{props.reason}</Text>
        </View>
      ) : null}
      {props.children}
    </MenuDisabledReason.Provider>
  );
}
