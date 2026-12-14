import { Text, View } from "nsh";

import type { Frontmatter, FrontmatterValue } from "@/components/chat/markdown/frontmatter";

export type FrontmatterPropertiesProps = {
  frontmatter: Frontmatter;
  testID?: string;
};

const PANEL = "mb-4 rounded-[9px] border border-interactive-border px-3 py-2.5 antialiased";
const META = "text-[12.5px] leading-[18px]";
const CODE = "min-w-0 whitespace-pre-wrap break-words font-mono text-syntax-foreground";
const PILL = "rounded-full bg-surface-subtle px-2 py-px";
const UI_START = "text-left rtl:text-right";
const AUTO_TEXT = { writingDirection: "auto" } as const;
const CODE_TEXT = { writingDirection: "ltr", textAlign: "left" } as const;

function PropertyValue(props: { value: FrontmatterValue; testID?: string }) {
  return () => {
    const { value, testID } = props;
    if (value.kind === "list") {
      return (
        <View testID={testID} class="min-w-0 flex-row flex-wrap gap-1 text-foreground">
          {value.items.map((item, index) => {
            const itemID = testID ? `${testID}-item-${index}` : undefined;
            return item === "" ? (
              <View testID={itemID} class={PILL} />
            ) : (
              <Text testID={itemID} class={`${PILL} break-words`} style={AUTO_TEXT}>{item}</Text>
            );
          })}
        </View>
      );
    }

    if (value.text === "") return <View testID={testID} class="min-w-0" />;

    if (value.kind === "code") {
      return (
        <Text testID={testID} class={`${CODE} text-[11.875px] leading-[18px]`} style={CODE_TEXT}>
          {value.text}
        </Text>
      );
    }

    return (
      <Text testID={testID} class={`min-w-0 whitespace-pre-wrap break-words text-foreground ${UI_START}`} style={AUTO_TEXT}>
        {value.text}
      </Text>
    );
  };
}

export function FrontmatterProperties(props: FrontmatterPropertiesProps) {
  return () => {
    const { frontmatter, testID } = props;
    if (frontmatter.kind === "raw") {
      return (
        <View testID={testID} selectable class={`${PANEL} bg-syntax-background`}>
          {frontmatter.text ? (
            <Text class={`${CODE} text-[15.2px] leading-[22px]`} style={CODE_TEXT}>{frontmatter.text}</Text>
          ) : null}
        </View>
      );
    }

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
          return [
            <Text
              testID={row ? `${row}-key` : undefined}
              class={`break-words text-muted-foreground ${UI_START}`}
              style={AUTO_TEXT}
            >
              {key}
            </Text>,
            <PropertyValue testID={row ? `${row}-value` : undefined} value={value} />,
          ];
        })}
      </View>
    );
  };
}
