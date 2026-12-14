import { Text, View } from "nsh";

import { LineDirectionMark, splitMarkedPlainTextLines, withLineDirectionMarks } from "../../src/ui/plain-text-line-direction";
import { plainTextLineDirectionStates } from "../../src/ui/plain-text-line-direction.states";

const PROSE = "font-sans text-[14px] leading-6 whitespace-pre-wrap";

export function PlainTextLineDirectionFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {plainTextLineDirectionStates.map(({ id, width, direction, nodes }) => {
        const marked = withLineDirectionMarks(nodes, id);
        return (
          <View testID={id} style={{ width, direction }} selectable>
            {splitMarkedPlainTextLines(marked).map((line, index) => {
              const mark = line[0];
              const lineDirection = mark instanceof LineDirectionMark ? mark.direction : direction;
              const lineID = `${id}-line-${index}`;
              return (
                <View testID={lineID} class="min-h-6">
                  {line.length > 0 && (
                    <Text
                      class={`w-full ${PROSE}`}
                      style={{ writingDirection: lineDirection, textAlign: lineDirection === "rtl" ? "right" : "left" }}
                    >
                      {line.map((node, run) => {
                        if (node instanceof LineDirectionMark) return null;
                        if (!(node instanceof Object)) return node;
                        return (
                          <View testID={`${lineID}-chip-${run}`} copyText={node.chip}>
                            <Text class={PROSE} style={{ writingDirection: "ltr" }}>{node.chip}</Text>
                          </View>
                        );
                      })}
                    </Text>
                  )}
                </View>
              );
            })}
          </View>
        );
      })}
    </View>
  );
}
