import { host, platform, View } from "nsh";

import { InlineCommentCard } from "../../src/ui/inline-comment-card";
import { inlineCommentCardColumns } from "../../src/ui/inline-comment-card.states";
import { probe } from "../probe";

export function InlineCommentCardFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start flex-row items-start gap-8 bg-background px-4 pb-4 pt-12 text-foreground">
      {inlineCommentCardColumns.map((column) => (
        <View class="items-start gap-3">
          {column.map(({ id, width, direction, props }) => (
            <View testID={`${id}-frame`} style={{ width, direction: direction ?? "ltr" }}>
              <InlineCommentCard testID={id} {...props} onEdit={probe(`${id}:onEdit`)} onDelete={probe(`${id}:onDelete`)} />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}
