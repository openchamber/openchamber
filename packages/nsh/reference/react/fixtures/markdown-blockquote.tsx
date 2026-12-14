import { useLayoutEffect } from "react";

import { MarkdownBlockquote } from "@/components/chat/markdown/MarkdownBlockquote";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as french } from "@/lib/i18n/messages/fr";

import { markdownBlockquoteRows } from "../../../src/ui/markdown-blockquote.states";

export function MarkdownBlockquoteFixture() {
  useLayoutEffect(() => {
    useI18nStore.setState({ locale: "fr", dictionary: french });
  }, []);

  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {markdownBlockquoteRows.map((row) => (
          <div key={row[0].id} style={{ display: "flex", gap: 12, height: 116 }}>
            {row.map(({ id, width, direction, props, paragraphs, text }) => (
              <div key={id} className="markdown-content" dir={direction} data-testid={`${id}-frame`} style={{ width, display: "flow-root" }}>
                <MarkdownBlockquote data-testid={id} {...props}>
                  {text ?? paragraphs.map((paragraph, index) => (
                    <p key={index} data-testid={`${id}-p${index + 1}`} dir={paragraph.dir}>
                      {paragraph.text}{paragraph.strong && <strong>{paragraph.strong}</strong>}
                    </p>
                  ))}
                </MarkdownBlockquote>
              </div>
            ))}
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
