import { Text } from "@/components/ui/text";

import { textStates } from "../../../src/ui/text.states";
import { Tag } from "./tag";

export function TextFixture() {
  return (
    <div className="typography-ui-label" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      {textStates.map((state) => (
        <Tag key={state.id} id={state.id}>
          <Text variant={state.variant}>{state.text}</Text>
        </Tag>
      ))}
    </div>
  );
}
