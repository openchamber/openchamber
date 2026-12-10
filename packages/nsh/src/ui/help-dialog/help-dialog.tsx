import { Scroll, Text, View } from "nsh";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../dialog/dialog";
import { Icon } from "../icon";
import type { IconName } from "../icon";

export const helpDialogStrings = {
  title: "Keyboard shortcuts",
  description: "Use these keyboard shortcuts to navigate OpenChamber efficiently",
  or: "or",
};

export type ShortcutRow = {
  id?: string;
  icon: IconName | null;
  label: string;
  keys: string[];
};

export type ShortcutSection = {
  title: string;
  column: "left" | "right";
  items: ShortcutRow[];
};

export type HelpDialogIDs = {
  popup?: string;
  title?: string;
  description?: string;
  tips?: string;
  column?: (at: number) => string;
  tip?: (at: number) => string;
  section?: (at: number) => string;
  sectionTitle?: (at: number) => string;
  row?: (at: number) => string;
  label?: (at: number) => string;
  key?: (row: number, at: number) => string;
};

export type HelpDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sections: ShortcutSection[];
  tips: string[];
  testIDs?: HelpDialogIDs;
};

type Numbered<T> = T & { at: number };

function number(sections: ShortcutSection[]) {
  let row = 0;
  return sections.map((section, at) => ({
    ...section,
    at,
    items: section.items.map((item) => ({ ...item, at: row++ })),
  }));
}

function Keys(props: { row: number; keys: string[]; testIDs?: HelpDialogIDs }) {
  return (
    <View class="shrink-0 flex-row items-center gap-1">
      {props.keys.map((combo, at) => (
        <>
          {at > 0 ? <Text class="mx-1 text-[12.5px] leading-[18px] text-muted-foreground">{helpDialogStrings.or}</Text> : null}
          <View testID={props.testIDs?.key?.(props.row, at)} class="flex-row items-center gap-1 rounded-[4px] bg-tile-inset px-1.5 py-0.5">
            <Text class="text-[12.5px] leading-[18px] text-foreground">{combo}</Text>
          </View>
        </>
      ))}
    </View>
  );
}

function Row(props: { item: Numbered<ShortcutRow>; testIDs?: HelpDialogIDs }) {
  return (
    <View testID={props.testIDs?.row?.(props.item.at)} class="flex-row items-center gap-3 px-2 py-1">
      <View class="min-w-0 shrink flex-row items-center gap-2">
        {props.item.icon ? <Icon name={props.item.icon} class="size-3.5 text-muted-foreground" /> : null}
        <View testID={props.testIDs?.label?.(props.item.at)} class="min-w-0 shrink">
          <Text class="text-[12.5px] leading-[18px]">{props.item.label}</Text>
        </View>
      </View>
      <View accessibilityElementsHidden class="min-w-4 flex-1 self-center border-b border-dotted border-border opacity-35" />
      <Keys row={props.item.at} keys={props.item.keys} testIDs={props.testIDs} />
    </View>
  );
}

function Section(props: { section: Numbered<Omit<ShortcutSection, "items"> & { items: Numbered<ShortcutRow>[] }>; testIDs?: HelpDialogIDs }) {
  return (
    <View testID={props.testIDs?.section?.(props.section.at)}>
      <View testID={props.testIDs?.sectionTitle?.(props.section.at)} role="header" class="mb-2 items-start text-muted-foreground">
        <Text class="text-[13.5px] leading-[20px] font-medium">{props.section.title}</Text>
      </View>
      <View class="gap-1">
        {props.section.items.map((item) => (
          <Row item={item} testIDs={props.testIDs} />
        ))}
      </View>
    </View>
  );
}

export function HelpDialog(props: HelpDialogProps) {
  const sections = () => number(props.sections);
  const ids = props.testIDs;
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent testID={ids?.popup} class="max-w-6xl overflow-hidden" layerClass="px-3 py-4">
        <DialogHeader>
          <DialogTitle testID={ids?.title} icon="command">
            {helpDialogStrings.title}
          </DialogTitle>
          <DialogDescription testID={ids?.description}>{helpDialogStrings.description}</DialogDescription>
        </DialogHeader>
        <Scroll class="mt-3 min-h-0 shrink" contentClass="pe-2.5">
          <View class="gap-x-12 gap-y-4 lg:flex-row">
            {(["left", "right"] as const).map((column, at) => (
              <View testID={ids?.column?.(at)} class="min-w-0 flex-1 gap-4">
                {sections()
                  .filter((section) => section.column === column)
                  .map((section) => (
                    <Section section={section} testIDs={ids} />
                  ))}
                {column === "right" ? (
                  <View testID={ids?.tips} class="gap-0.5 px-2 text-muted-foreground">
                    {props.tips.map((tip, index) => (
                      <View testID={ids?.tip?.(index)}>
                        <Text class="text-[12.5px] leading-[18px]">{`• ${tip}`}</Text>
                      </View>
                    ))}
                  </View>
                ) : null}
              </View>
            ))}
          </View>
        </Scroll>
      </DialogContent>
    </Dialog>
  );
}
