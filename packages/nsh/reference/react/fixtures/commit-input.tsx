import { useLayoutEffect, useState } from "react";

import { CommitInput } from "@/components/views/git/CommitInput";
import { I18nProvider } from "@/lib/i18n";
import { useUIStore } from "@/stores/useUIStore";

import { commitInputStates } from "../../../src/ui/commit-input.states";
import type { CommitInputState } from "../../../src/ui/commit-input.states";
import { Tag } from "./tag";

function CommitInputFrame({ state }: { state: CommitInputState }) {
  const { id, width, direction, props } = state;
  const [value, setValue] = useState(props.value);
  return (
    <div dir={direction} data-testid={`${id}-frame`} style={{ width, display: "flex" }}>
      <Tag id={id}>
        <CommitInput {...props} value={value} onChange={setValue} onSubmit={() => undefined} />
      </Tag>
    </div>
  );
}

export function CommitInputFixture() {
  useLayoutEffect(() => {
    const { inputSpellcheckEnabled } = useUIStore.getState();
    useUIStore.setState({ inputSpellcheckEnabled: false });
    return () => useUIStore.setState({ inputSpellcheckEnabled });
  }, []);

  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {commitInputStates.map((state) => <CommitInputFrame key={state.id} state={state} />)}
      </div>
    </I18nProvider>
  );
}
