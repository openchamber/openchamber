import { cloneElement, isValidElement } from "react";

import { withLineDirectionMarks } from "@/components/chat/message/parts/plainTextLineDirection";

import { splitMarkedPlainTextLines } from "../../../src/ui/plain-text-line-direction";
import { plainTextLineDirectionStates } from "../../../src/ui/plain-text-line-direction.states";

export function PlainTextLineDirectionFixture() {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      {plainTextLineDirectionStates.map(({ id, width, direction, nodes }) => {
        const marked = withLineDirectionMarks(
          nodes.map((node, index) => node instanceof Object ? (
            <span key={`${node.chip}-${index}`} data-fixture-chip="" style={{ display: "inline-block" }} dir="ltr">
              {node.chip}
            </span>
          ) : node),
          id,
        );
        return (
          <div key={id} data-testid={id} dir={direction} style={{ width }}>
            {splitMarkedPlainTextLines(marked).map((line, index) => {
              const lineID = `${id}-line-${index}`;
              return (
                <div
                  key={lineID}
                  data-testid={lineID}
                  className="break-words font-sans typography-markdown-body whitespace-pre-wrap [unicode-bidi:plaintext] text-start"
                  style={{ minHeight: 24 }}
                >
                  {line.map((node, run) => {
                    if (!isValidElement<{ "data-fixture-chip"?: string; "data-testid"?: string }>(node)
                      || node.props["data-fixture-chip"] !== "") return node;
                    return cloneElement(node, { "data-testid": `${lineID}-chip-${run}` });
                  })}
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
