import { signal, Text, View } from "nsh";
import type { JSX } from "nsh";

export type FilePathLabelProps = {
  path: string;
  className?: string;
  title?: string | null;
  trailing?: JSX.Element;
  testID?: string;
};

const PATH_TEXT_STYLE = { writingDirection: "ltr" } as const;
const TRAILING_RESERVE = 18;

export function FilePathLabel(props: FilePathLabelProps) {
  const boxWidth = signal<number | undefined>(undefined);
  const pathWidth = signal(0);
  const title = () => props.title === undefined ? props.path : props.title;
  const visiblePath = () => {
    const path = props.path;
    const width = boxWidth();
    const requiredWidth = pathWidth() + (props.trailing ? TRAILING_RESERVE : 0);
    if (width === undefined || Math.round(requiredWidth) <= Math.round(width)) return path;
    return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
  };

  return (
    <View
      testID={props.testID}
      class={`relative min-w-0 flex-1 overflow-hidden ${props.className ?? ""}`}
      tooltip={title() ? <Text style={PATH_TEXT_STYLE}>{title()}</Text> : undefined}
      style={{ direction: "ltr" }}
    >
      <View
        accessibilityElementsHidden
        class="invisible pointer-events-none absolute inset-0 flex-row items-start"
        onLayout={({ bounds }) => boxWidth.set(bounds.size.width)}
      >
        {props.path ? (
          <Text
            class="shrink-0 whitespace-nowrap"
            style={PATH_TEXT_STYLE}
            onTextLayout={({ lines }) => pathWidth.set(lines[0]?.bounds.size.width ?? 0)}
          >
            {props.path}
          </Text>
        ) : null}
      </View>
      {props.trailing ? (
        <View class="min-w-0 flex-row items-center gap-1.5">
          {props.path ? <Text class="min-w-0 shrink truncate" style={PATH_TEXT_STYLE}>{visiblePath()}</Text> : <View />}
          {props.trailing}
        </View>
      ) : props.path ? (
        <Text class="truncate" style={PATH_TEXT_STYLE}>{visiblePath()}</Text>
      ) : null}
    </View>
  );
}
