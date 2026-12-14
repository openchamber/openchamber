import { StreamingPlainTextOutput } from "@/components/chat/message/parts/toolRow/StreamingPlainTextOutput";

import { streamingPlainTextOutputStates } from "../../../src/ui/streaming-plain-text-output.states";
import { Tag } from "./tag";

export function StreamingPlainTextOutputFixture() {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      {streamingPlainTextOutputStates.map(({ id, width, direction, props }) => (
        <div key={id} dir={direction} data-testid={`${id}-frame`} className="typography-code text-muted-foreground" style={{ width }}>
          <Tag id={id}>
            <StreamingPlainTextOutput {...props} />
          </Tag>
        </div>
      ))}
    </div>
  );
}
