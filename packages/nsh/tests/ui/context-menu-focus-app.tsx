import { mount, signal, Text, View } from "nsh";

import { ContextMenu, ContextMenuItem } from "../../src/ui/context-menu";
import { createPressFocus, focusedButton, releaseButtonFocus } from "../../src/ui/press-focus";

function Page() {
  const pressFocus = createPressFocus();
  const noted = signal("nothing");
  return (
    <View class="flex-1" onTouchStartCapture={releaseButtonFocus}>
      <ContextMenu trigger={(
        <View testID="row" role="button" accessibilityLabel="Row" class="h-8 w-40" ref={pressFocus.ref}
          onPressDown={pressFocus.onPressDown} onFocus={pressFocus.onFocus} onBlur={pressFocus.onBlur} onPress={() => undefined}><Text>Row</Text></View>
      )}>
        <ContextMenuItem testID="item"><Text>Rename</Text></ContextMenuItem>
      </ContextMenu>
      <View testID="read" class="h-8 w-40" onMouseEnter={() => noted.set(focusedButton() ? "row" : "nothing")} />
      <Text testID="noted">{() => `noted ${noted()}`}</Text>
      <View testID="empty" class="mt-60 h-8 w-40" focusable={false} onPress={() => undefined} />
    </View>
  );
}

mount(() => <Page />);
