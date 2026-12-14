import { useLayoutEffect } from "react";

import { FolderGonePane } from "@/components/session/FolderGonePane";
import { I18nProvider } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/uk";
import { useI18nStore } from "@/lib/i18n/store";
import { parseNodeMarks, useNodesStore } from "@/lib/locations/nodes-store";

import { folderGonePaneFrameHeight, folderGonePaneRows, folderGonePaneStates } from "../../../src/ui/folder-gone-pane.states";
import { Tagger } from "./tag";

const marks = parseNodeMarks(folderGonePaneStates.flatMap(({ props: { nodeId, machineName } }) =>
  nodeId && machineName !== undefined
    ? [{ id: nodeId, name: machineName, state: "complete", reach: "online" }]
    : [],
));

export function FolderGonePaneFixture() {
  useLayoutEffect(() => {
    const { locale, dictionary } = useI18nStore.getState();
    const { nodes } = useNodesStore.getState();
    useI18nStore.setState({ locale: "uk", dictionary: dict });
    useNodesStore.setState({ nodes: new Map(marks?.map((mark) => [mark.id, mark])) });
    return () => {
      useNodesStore.setState({ nodes });
      useI18nStore.setState({ locale, dictionary });
    };
  }, []);

  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {folderGonePaneRows.map((row) => (
          <div key={row[0].id} style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
            {row.map(({ id, width, direction, props }) => (
              <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width, height: folderGonePaneFrameHeight }}>
                <FolderGonePane directory={props.directory} />
              </div>
            ))}
          </div>
        ))}
        <Tagger apply={(root) => {
          for (const { id } of folderGonePaneStates) {
            const pane = root.querySelector(`[data-testid="${id}-frame"] > [role="status"]`);
            pane?.setAttribute("data-testid", id);
            pane?.children[0]?.setAttribute("data-testid", `${id}-icon`);
            pane?.children[1]?.setAttribute("data-testid", `${id}-title`);
            pane?.children[2]?.setAttribute("data-testid", `${id}-body`);
          }
        }} />
      </div>
    </I18nProvider>
  );
}
