import { View } from "nsh";
import type { JSX } from "nsh";

import { renderFileToolbarPath } from "../../src/ui/render-file-toolbar-path";
import { RENDER_FILE_TOOLBAR_COPY_LABEL, renderFileToolbarPathStates } from "../../src/ui/render-file-toolbar-path.states";
import { probe } from "../probe";

function PlainLabelBox(props: { id: string | null; children: JSX.Element }) {
  return props.id ? <View testID={props.id} class="min-w-0 flex-1 flex-row">{props.children}</View> : props.children;
}

export function RenderFileToolbarPathFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {renderFileToolbarPathStates.map(({ id, width, direction, path, copied, pathLabelCopies, showsPathLabel }) => (
        <View testID={`${id}-frame`} class="h-8 flex-row items-center" style={{ width, direction }}>
          <PlainLabelBox id={showsPathLabel && !pathLabelCopies ? id : null}>
            {renderFileToolbarPath({
              testID: id,
              clipboard: { copiedPath: copied, copyPath: async (announce) => probe(`${id}:copy:${announce}`)() },
              fileKinds: { displaySelectedPath: path },
              copyPathLabel: RENDER_FILE_TOOLBAR_COPY_LABEL,
              pathLabelCopies,
              showsPathLabel,
            })}
          </PlainLabelBox>
        </View>
      ))}
    </View>
  );
}
