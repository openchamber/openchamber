import { host, platform, View } from "nsh";

import { MarkdownContent } from "../../src/ui/markdown";
import { markdownColumns } from "../../src/ui/markdown.states";
import { probe } from "../probe";

export function MarkdownContentFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start flex-row items-start gap-4 bg-background p-4 text-foreground antialiased">
      {markdownColumns.map((column) => (
        <View class="items-start gap-3">
          {column.map(({ id, width, direction, props }) => (
            <View testID={`${id}-frame`} style={{ width, direction }}>
              <MarkdownContent testID={id} onLinkPress={(href) => probe(href)()} {...props} />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}
