import { host, platform, signal, View } from "nsh";

import { Button } from "../../src/ui/button";
import { DiagramEditor } from "../../src/ui/diagram-editor";
import { diagramEditorFrameHeight, diagramEditorPolicyCases, diagramEditorRows, diagramEditorSwitch } from "../../src/ui/diagram-editor.states";
import { probe } from "../probe";

function SwitchFixture() {
  const xml = signal(diagramEditorSwitch.initial);
  const blocked = signal(false);
  let editor: { getXml(): string } | null = null;
  return (
    <View testID="fixture" class="w-[420px]">
      <View class="flex-row gap-2">
        <Button testID="diagram-editor-switch" label="Switch file" onPress={() => xml.set(diagramEditorSwitch.next)} />
        <Button testID="diagram-editor-read" label="Read XML" onPress={() => probe(`xml-current:${editor?.getXml() === xml()}`)()} />
        <Button testID="diagram-editor-revoke" label="Block external editor" onPress={() => blocked.set(true)} />
      </View>
      <View class="h-[400px]">
        <DiagramEditor ref={(handle) => { editor = handle; }} testID="diagram-editor-switched" xml={xml()} enterpriseMode={blocked()} />
      </View>
    </View>
  );
}

export function DiagramEditorFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  if (host.params.state === "diagram-editor-file-switch") return <SwitchFixture />;
  if (host.params.blocked === "true" || host.params.state === "diagram-editor-policy") {
    return (
      <View testID="fixture" class="w-[420px]">
        {diagramEditorPolicyCases.map(({ id, enterpriseMode }) => (
          <View testID={`${id}-frame`} class="h-[400px]">
            <DiagramEditor testID={id} xml="<mxfile/>" enterpriseMode={enterpriseMode} />
          </View>
        ))}
      </View>
    );
  }

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4">
      {diagramEditorRows.map((row) => (
        <View class="flex-row items-start gap-3">
          {row.map(({ id, width, direction, props }) => (
            <View testID={`${id}-frame`} class="overflow-hidden" style={{ width, height: diagramEditorFrameHeight, direction }}>
              <DiagramEditor testID={id} {...props} enterpriseMode={false} onChange={probe(`${id}-change`)} />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}
