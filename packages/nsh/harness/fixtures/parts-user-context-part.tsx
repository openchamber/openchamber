import { host, platform, View } from "nsh";

import UserContextPart from "../../src/ui/parts-user-context-part";
import type { OpenCommentSource, QuoteHighlights } from "../../src/ui/parts-user-context-part";
import { partsUserContextPartStates } from "../../src/ui/parts-user-context-part.states";
import { probe } from "../probe";

const opener = (id: string): OpenCommentSource => ({
  canOpen: () => true,
  open: (comment) => probe(`${id}:open:${comment.fileLabel}:${comment.startLine}`)(),
  opensDiff: (origin) => Boolean(origin && origin.kind !== "working-tree"),
});

const highlights = (id: string): QuoteHighlights => ({
  reveal: (messageId) => probe(`${id}:reveal:${messageId}`)(),
});

export function PartsUserContextPartFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  const withOpener = host.params.opener === "true";
  const withHighlights = host.params.highlights === "true";

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {partsUserContextPartStates.map(({ id, width, direction, payload, collapsed }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <UserContextPart
            testID={id}
            payload={payload}
            collapsed={collapsed}
            onExpand={probe(`${id}:expand`)}
            attachmentFilenames={[]}
            openCommentSource={withOpener ? opener(id) : undefined}
            quoteHighlights={withHighlights ? highlights(id) : null}
            legacyChatQuoteAnchor={withHighlights ? (quote) => ({ text: quote, prefix: "", suffix: "", start: 0 }) : undefined}
          />
        </View>
      ))}
    </View>
  );
}
