import { effect, signal, Text, View } from "nsh";
import type { JSX, TextLayoutLine, ViewRef } from "nsh";

import type { Frontmatter, FrontmatterValue } from "@/components/chat/markdown/frontmatter";

import { FIND_CLASSES } from "./markdown-classes";
import type { MarkdownFind } from "./markdown-find";

export type FrontmatterPropertiesProps = {
  frontmatter: Frontmatter;
  find?: MarkdownFind;
  testID?: string;
};

const PANEL = "mb-4 rounded-[9px] border border-interactive-border px-3 py-2.5 antialiased";
const META = "text-[12.5px] leading-[18px]";
const CODE = "min-w-0 whitespace-pre-wrap break-words font-mono text-syntax-foreground";
const PILL = "rounded-full bg-surface-subtle px-2 py-px";
const UI_START = "text-left rtl:text-right";
const AUTO_TEXT = { writingDirection: "auto" } as const;
const CODE_TEXT = { writingDirection: "ltr", textAlign: "left" } as const;

const valueTexts = (value: FrontmatterValue) => value.kind === "list" ? value.items : [value.text];

const frontmatterTexts = (frontmatter: Frontmatter) =>
  frontmatter.kind === "raw" ? [frontmatter.text] : frontmatter.properties.flatMap(({ key, value }) => [key, ...valueTexts(value)]);

function lineAt(lines: readonly TextLayoutLine[], text: string, offset: number) {
  let found = lines[0];
  let from = 0;
  for (const line of lines) {
    const shown = line.text.trim();
    const at = text.indexOf(shown, from);
    if (!shown || at === -1) continue;
    if (at > offset) break;
    found = line;
    from = at + shown.length;
  }
  return found;
}

type FoundTextProps = {
  text: string;
  index: number;
  find?: MarkdownFind;
  class: string;
  style: typeof AUTO_TEXT | typeof CODE_TEXT;
  testID?: string;
};

function FoundText(props: FoundTextProps) {
  const lines = signal<readonly TextLayoutLine[]>([]);
  const node = signal<ViewRef | null>(null);
  effect(() => {
    const mark = props.find?.propertyMark(props.index);
    const current = mark?.ranges[mark.current];
    const view = node();
    if (!current || !view) return;
    const line = lineAt(lines(), props.text, current.start);
    if (line) props.find?.reportProperty(view, line.bounds.origin.y, line.bounds.size.height);
  });
  const content = (): JSX.Element => {
    const mark = props.find?.propertyMark(props.index);
    if (!mark?.ranges.length) return props.text;
    let end = 0;
    return [
      ...mark.ranges.flatMap((range, index) => {
        const before = props.text.slice(end, range.start);
        end = range.end;
        return [
          before,
          <Text class={index === mark.current ? FIND_CLASSES.searchMatchCurrent : FIND_CLASSES.searchMatch}>
            {props.text.slice(range.start, range.end)}
          </Text>,
        ];
      }),
      props.text.slice(end),
    ];
  };
  return (
    <Text
      ref={(view: ViewRef) => node.set(view)}
      testID={props.testID}
      class={props.class}
      style={props.style}
      onTextLayout={props.find ? (event) => lines.set(event.lines) : undefined}
    >
      {content}
    </Text>
  );
}

function PropertyValue(props: { value: FrontmatterValue; index: number; find?: MarkdownFind; testID?: string }) {
  return () => {
    const { value, index: first, find, testID } = props;
    if (value.kind === "list") {
      return (
        <View testID={testID} class="min-w-0 flex-row flex-wrap gap-1 text-foreground">
          {value.items.map((item, index) => {
            const itemID = testID ? `${testID}-item-${index}` : undefined;
            return item === "" ? (
              <View testID={itemID} class={PILL} />
            ) : (
              <FoundText testID={itemID} class={`${PILL} break-words`} style={AUTO_TEXT} text={item} index={first + index} find={find} />
            );
          })}
        </View>
      );
    }

    if (value.text === "") return <View testID={testID} class="min-w-0" />;

    if (value.kind === "code") {
      return (
        <FoundText testID={testID} class={`${CODE} text-[11.875px] leading-[18px]`} style={CODE_TEXT} text={value.text} index={first} find={find} />
      );
    }

    return (
      <FoundText
        testID={testID}
        class={`min-w-0 whitespace-pre-wrap break-words text-foreground ${UI_START}`}
        style={AUTO_TEXT}
        text={value.text}
        index={first}
        find={find}
      />
    );
  };
}

export function FrontmatterProperties(props: FrontmatterPropertiesProps) {
  effect(() => props.find?.attachProperties(() => frontmatterTexts(props.frontmatter)));
  return () => {
    const { frontmatter, find, testID } = props;
    if (frontmatter.kind === "raw") {
      return (
        <View testID={testID} selectable class={`${PANEL} bg-syntax-background`}>
          {frontmatter.text ? (
            <FoundText class={`${CODE} text-[15.2px] leading-[22px]`} style={CODE_TEXT} text={frontmatter.text} index={0} find={find} />
          ) : null}
        </View>
      );
    }

    let next = 0;
    return (
      <View
        testID={testID}
        role="list"
        selectable
        class={`${PANEL} ${META} grid items-baseline gap-x-4 gap-y-1.5`}
        style={{ gridTemplateColumns: "fit-content(40%) minmax(0, 1fr)" }}
      >
        {frontmatter.properties.flatMap(({ key, value }, index) => {
          const row = testID ? `${testID}-property-${index}` : undefined;
          const first = next;
          next += 1 + valueTexts(value).length;
          return [
            <FoundText
              testID={row ? `${row}-key` : undefined}
              class={`break-words text-muted-foreground ${UI_START}`}
              style={AUTO_TEXT}
              text={key}
              index={first}
              find={find}
            />,
            <PropertyValue testID={row ? `${row}-value` : undefined} value={value} index={first + 1} find={find} />,
          ];
        })}
      </View>
    );
  };
}
