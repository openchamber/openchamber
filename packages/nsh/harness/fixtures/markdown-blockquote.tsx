import { host, platform, Text, View } from "nsh";
import { addTranslations, setLocale } from "nsh/i18n";

import french from "../../src/lib/i18n/catalogs/fr.json";
import { MarkdownBlockquote } from "../../src/ui/markdown-blockquote";
import { markdownBlockquoteRows } from "../../src/ui/markdown-blockquote.states";
import { probe } from "../probe";

export function MarkdownBlockquoteFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  addTranslations({ fr: french });
  setLocale("fr");
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {markdownBlockquoteRows.map((row) => (
        <View class="h-[116px] flex-row items-start gap-3">
          {row.map(({ id, width, direction, props, paragraphs, text }) => (
            <View testID={`${id}-frame`} class="h-full pt-[10.4px]" style={{ width, direction }}>
              <MarkdownBlockquote testID={id} {...props}>
                {text ?? paragraphs.map((paragraph, index) => (
                  <Text
                    testID={`${id}-p${index + 1}`}
                    style={{ writingDirection: paragraph.dir ?? "auto", textAlign: "start" }}
                  >
                    {paragraph.text}{paragraph.strong && <Text class="font-bold">{paragraph.strong}</Text>}
                  </Text>
                ))}
              </MarkdownBlockquote>
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}
