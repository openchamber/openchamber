import { Storage, Text, View, mount, signal } from "nsh";
import type { InputRef } from "nsh";
import { Input } from "nsh/base";

import { useSessionRowRename } from "../../../../../../src/ported/components/session/sidebar/sessions/useSessionRowRename";
import { useHook } from "../../../../../../src/state/hooks/use-hook";

import { ROW_RENAME_KEY } from "./use-session-row-rename-keys";

const log: string[] = [];
const record = (entry: string) => {
  log.push(entry);
  void Storage.setItem(ROW_RENAME_KEY, JSON.stringify(log));
};

const recordSelect = (input: InputRef | null) => {
  if (!input) return null;
  const setSelection = input.setSelection.bind(input);
  input.setSelection = (start, end) => {
    record(`select:${start}:${end}`);
    setSelection(start, end);
  };
  return input;
};

function Button(props: { id: string; onPress: () => void }) {
  return (
    <View testID={props.id} role="button" accessibilityLabel={props.id} onPress={props.onPress} class="h-6">
      <Text>{props.id}</Text>
    </View>
  );
}

function RenameRow() {
  const editing = signal(false);
  const title = signal("Old title");
  const rename = useHook(() => useSessionRowRename({
    isEditing: editing(),
    sessionRowKey: "row",
    editTitle: title(),
    handleSaveEdit: (override) => {
      record(`save:${override ?? ""}`);
      editing.set(false);
    },
  }));
  return (
    <View class="gap-2">
      <Button id="edit" onPress={() => editing.set(true)} />
      {editing() ? (
        <View testID="form" ref={(form) => rename().bindForm(form)} onFocusOut={() => rename().handleFormFocusOut()}>
          <Input
            testID="input"
            ref={(input) => rename().bindRenameInput(recordSelect(input))}
            accessibilityLabel="Title"
            value={title()}
            onChange={({ value }) => title.set(value)}
            onFocus={() => record("focus")}
            onSelectionChange={({ start, end }) => record(`selection:${start}:${end}`)}
          />
        </View>
      ) : null}
      <Input testID="outside" accessibilityLabel="Outside" value="" />
    </View>
  );
}

mount(() => <RenameRow />);
