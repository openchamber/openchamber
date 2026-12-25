import { effect, reduceMotion, signal, View, windowSize } from "nsh";

import { waitingBlink } from "./clock";
import { rem } from "./root-size";
import { Skeleton } from "./skeleton";
import { chatColumnWidth, columnMaxWidth } from "./chat-column-width";

const groups = [
  { tools: [[96, 208], [80, 144], [96, 256]], lines: ["96px", "92%", "78%"] },
  { tools: [[80, 160], [96, 192]], lines: ["80px", "88%", "70%"] },
  { tools: [[112, 176], [96, 224]], lines: ["96px", "84%", "64%"] },
] as const;

export function HydrationSkeleton(props: { waiting: boolean; freezeAt?: "bright" | "dim" }) {
  const width = signal(0);
  const columnPadding = () => {
    const viewport = windowSize().width;
    return viewport >= 1024
      ? Math.min(rem(1.5), Math.max(rem(1), width() * 0.03))
      : Math.min(rem(1), Math.max(rem(0.75), viewport * 0.025));
  };

  const capturedDim = signal<boolean | undefined>(undefined);
  const active = () => props.waiting && !reduceMotion();
  const blink = waitingBlink(() => active() && capturedDim() === undefined);
  effect(() => {
    const phase = props.freezeAt;
    if (!phase || !active()) {
      capturedDim.set(undefined);
      return;
    }
    if (capturedDim() !== undefined) return;
    const dim = blink();
    if (dim === (phase === "dim")) capturedDim.set(dim);
  });

  return (
    <View
      testID="hydration-skeleton"
      class={`w-full gap-4 ${active() && (capturedDim() ?? blink()) ? "opacity-40" : ""}`}
      onLayout={({ bounds }) => width.set(bounds.size.width)}
    >
      {groups.map(({ tools, lines }, groupIndex) => {
        const group = `hydration-skeleton-group-${groupIndex + 1}`;
        return (
          <View testID={group} class="w-full items-center">
            <View
              testID={`${group}-column`}
              class="w-full"
              style={{ maxWidth: columnMaxWidth(chatColumnWidth()), paddingHorizontal: columnPadding() }}
            >
              <View class="gap-2.5 px-4 py-3">
                <View class="gap-1.5">
                  {tools.map(([title, detail], rowIndex) => {
                    const row = `${group}-tool-${rowIndex + 1}`;
                    return (
                      <View testID={row} class="w-full flex-row items-center gap-2">
                        <Skeleton testID={`${row}-icon`} class="size-3.5 shrink-0 rounded-full" />
                        <Skeleton testID={`${row}-title`} class={`h-4 w-[${title}px] shrink rounded-[7px]`} />
                        <Skeleton testID={`${row}-detail`} class={`h-4 w-[${detail}px] shrink rounded-[7px]`} />
                      </View>
                    );
                  })}
                </View>
                <View class="gap-1.5 pt-1">
                  {lines.map((line, lineIndex) => (
                    <Skeleton testID={`${group}-text-${lineIndex + 1}`} class={`h-4 w-[${line}] rounded-[7px]`} />
                  ))}
                </View>
              </View>
            </View>
          </View>
        );
      })}
    </View>
  );
}
