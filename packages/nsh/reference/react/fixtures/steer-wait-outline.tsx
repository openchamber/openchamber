import { SteerWaitOutline } from "@/components/chat/message/SteerWaitOutline";
import { dict as arabic } from "@/lib/i18n/messages/ar";

import { steerWaitOutlineStates } from "../../../src/ui/steer-wait-outline.states";
import { Tag, Tagger } from "./tag";

export function SteerWaitOutlineFixture() {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      <style>{`[data-outline-collapsed] > span > [aria-hidden] { max-width: 0; max-height: 0; }`}</style>
      {steerWaitOutlineStates.map(({ id, direction, box, collapsed, message, translation }) => (
        <div
          key={id}
          dir={direction}
          data-testid={`${id}-frame`}
          data-outline-collapsed={collapsed ? "" : undefined}
          className={collapsed ? "relative border border-transparent" : "relative border border-transparent px-5 py-3"}
          style={{
            width: collapsed ? 2 : box.width,
            height: collapsed ? 2 : box.height,
            backgroundColor: collapsed ? undefined : "var(--chat-user-message-bg)",
            borderTopLeftRadius: box.topLeft,
            borderTopRightRadius: box.topRight,
            borderBottomRightRadius: box.bottomRight,
            borderBottomLeftRadius: box.bottomLeft,
          }}
        >
          <Tag id={id}>
            <SteerWaitOutline />
          </Tag>
          {message || translation ? (
            <div data-testid={`${id}-message`} className="text-[14px] leading-[20px] text-start">
              {translation ? arabic[translation] : message}
            </div>
          ) : null}
        </div>
      ))}
      <Tagger apply={(root) => {
        for (const { id } of steerWaitOutlineStates) {
          root.querySelector(`[data-testid="${id}"] > svg`)?.setAttribute("data-testid", `${id}-stroke`);
        }
      }} />
    </div>
  );
}
