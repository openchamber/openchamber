import { reduceMotion, Text, View } from "nsh";
import type { ViewRef } from "nsh";

import { useHook } from "../state/hooks/use-hook";
import { useWidthMorph } from "./motion/size-morph";

export type DraftProjectNameProps = {
  label: string;
  trailingText?: string;
  testID?: string;
};

function lastGraphemeStart(label: string): number {
  const end = label.endsWith("\u2069") ? label.length - 1 : label.length;
  return label.slice(0, end).match(/\P{M}\p{M}*$/u)?.index ?? label.length;
}

export function DraftProjectName(props: DraftProjectNameProps) {
  let target: ViewRef | null = null;
  const morphRef = { get current() { return reduceMotion() ? null : target; } };
  const parts = useHook(() => {
    const { label, trailingText } = props;
    const punctuation = trailingText?.match(/^\s*\p{P}+/u)?.[0] ?? "";
    useWidthMorph(morphRef);
    return {
      label,
      punctuation,
      joinAt: punctuation ? lastGraphemeStart(label) : label.length,
      words: trailingText?.slice(punctuation.length),
    };
  });
  const text = () => {
    const { label, punctuation, joinAt } = parts();
    return (
      <>
        {label.slice(0, joinAt)}
        {punctuation ? (
          <Text class="whitespace-nowrap">
            {label.slice(joinAt)}
            <Text class="font-normal">{punctuation}</Text>
          </Text>
        ) : null}
      </>
    );
  };

  return (
    <>
      <View
        ref={(view) => { target = view; }}
        testID={props.testID}
        class="relative max-w-full self-start"
        copyText={`${parts().label}${parts().punctuation}`}
      >
        {parts().label || parts().punctuation ? (
          <Text class={`text-start ${parts().label ? "font-medium" : "font-normal"} ${props.trailingText === undefined ? "whitespace-nowrap overflow-hidden" : ""}`}>
            {text()}
          </Text>
        ) : null}
      </View>
      {parts().words?.trim() ? <Text class={`min-w-0 shrink ${/^\s/.test(parts().words ?? "") ? "ms-[0.46875rem]" : ""}`}>{parts().words?.trimStart()}</Text> : null}
    </>
  );
}
