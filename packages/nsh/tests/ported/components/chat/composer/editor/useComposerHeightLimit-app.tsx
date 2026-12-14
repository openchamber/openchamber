import { Text, View, mount, signal } from "nsh";

import {
  type ComposerHeightLayout,
  useComposerHeightLimit,
} from "../../../../../../src/ported/components/chat/composer/editor/useComposerHeightLimit";
import { useHook } from "../../../../../../src/state/hooks/use-hook";

const LINE = 21;
// The box is 32 points taller than its text view: the editor's chrome.
const plain: ComposerHeightLayout = { lineHeight: LINE, editorHeight: 200, renderedScrollHeight: 168 };
const roomy: ComposerHeightLayout = { ...plain, bound: { boundHeight: 300, branchHeight: 260, hostHeight: 200 } };
const tight: ComposerHeightLayout = { ...plain, bound: { boundHeight: 220, branchHeight: 260, hostHeight: 200 } };
const crowded: ComposerHeightLayout = { ...plain, bound: { boundHeight: 60, branchHeight: 260, hostHeight: 200 } };

const active = signal(false);
const disabled = signal(false);
const layout = signal<ComposerHeightLayout | null>(null);

function Host() {
  const limit = useHook(() => useComposerHeightLimit({
    active: active(),
    disabled: disabled(),
    layout: layout(),
    maxLines: 8,
    boundGapPx: 8,
  }));
  return <Text testID="limit">{String(limit())}</Text>;
}

function Button(props: { id: string; onPress: () => void }) {
  return (
    <View testID={props.id} role="button" accessibilityLabel={props.id} onPress={props.onPress}>
      <Text>{props.id}</Text>
    </View>
  );
}

mount(() => (
  <View>
    <Host />
    <Button id="activate" onPress={() => active.set(true)} />
    <Button id="deactivate" onPress={() => active.set(false)} />
    <Button id="disable" onPress={() => disabled.set(true)} />
    <Button id="enable" onPress={() => disabled.set(false)} />
    <Button id="plain" onPress={() => layout.set(plain)} />
    <Button id="roomy" onPress={() => layout.set(roomy)} />
    <Button id="tight" onPress={() => layout.set(tight)} />
    <Button id="crowded" onPress={() => layout.set(crowded)} />
    <Button id="unmeasured" onPress={() => layout.set(null)} />
    <Button id="no-line-height" onPress={() => layout.set({ ...plain, lineHeight: 0 })} />
  </View>
));
