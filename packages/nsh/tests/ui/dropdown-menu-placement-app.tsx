import { mount, Text, View } from "nsh";

import { ContextMenu, ContextMenuItem } from "../../src/ui/context-menu";
import { DropdownMenu, DropdownMenuItem } from "../../src/ui/dropdown-menu/dropdown-menu";

// Triggers 100 wide with menus 300 wide, in a window of 800.
function Case(props: { id: string; left: number; align: "start" | "end" }) {
  return (
    <DropdownMenu
      align={props.align}
      contentClass="w-[300px]"
      trigger={<View testID={props.id} role="button" class="absolute top-10 h-6 w-[100px]" style={{ left: props.left }}><Text>{props.id}</Text></View>}
    >
      <DropdownMenuItem testID={`${props.id}-item`} label="First" />
    </DropdownMenu>
  );
}

function RightClick(props: { id: string; left: number }) {
  return (
    <View class="absolute top-40" style={{ left: props.left }}>
      <ContextMenu popupClass="w-[300px]" triggerTestID={props.id} triggerFocusable triggerClass="h-7 w-7">
        <ContextMenuItem testID={`${props.id}-item`} label="First" />
      </ContextMenu>
    </View>
  );
}

mount(() => (
  <View class="flex-1">
    <Case id="end-near-left" left={60} align="end" />
    <Case id="end-with-room" left={350} align="end" />
    <Case id="start-near-right" left={640} align="start" />
    <RightClick id="context-with-room" left={200} />
    <RightClick id="context-near-right" left={760} />
  </View>
));
