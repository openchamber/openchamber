import { useEffect } from "react";
import { settleAppLinkConfirmation } from "@/components/chat/appLinkConfirmation";
import { LinkedItemOpenControl } from "@/components/session/LinkedItemOpenControl";

import { linkedItemOpenControlStates } from "../../../src/ui/linked-item-open-control.states";
import { Tag } from "./tag";

export function LinkedItemOpenControlFixture() {
  useEffect(() => () => settleAppLinkConfirmation("cancel"), []);

  return (
    <div className="flex flex-col items-start gap-3 bg-background p-4 text-foreground">
      {linkedItemOpenControlStates.map(({ id, width, direction, url, dimmed }) => (
        <div
          key={id}
          dir={direction}
          data-testid={`${id}-frame`}
          className="flex h-8 items-center"
          style={{ width, opacity: dimmed ? 0.5 : 1 }}
          onClickCapture={(event) => {
            if (event.target instanceof Element && event.target.closest("a[href]")) event.preventDefault();
          }}
        >
          <Tag id={id}>
            <LinkedItemOpenControl url={url} />
          </Tag>
        </div>
      ))}
    </div>
  );
}
