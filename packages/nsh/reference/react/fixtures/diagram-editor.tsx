import { useLayoutEffect, useRef, useState } from "react";

import { DiagramEditor } from "@/components/diagram/DiagramEditor";
import { Button } from "@/components/ui/button";
import { useEnterpriseMode, useEnterprisePolicyStore } from "@/stores/useEnterprisePolicyStore";

import { diagramEditorFrameHeight, diagramEditorPolicyCases, diagramEditorRows, diagramEditorSwitch } from "../../../src/ui/diagram-editor.states";
import { Tag, Tagger } from "./tag";

export function DiagramEditorFixture() {
  const params = new URLSearchParams(location.search);
  if (params.get("state") === "diagram-editor-file-switch") return <SwitchFixture />;
  if (params.get("blocked") === "true" || params.get("state") === "diagram-editor-policy") return <PolicyFixture />;
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      {diagramEditorRows.map((row) => (
        <div key={row[0].id} style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
          {row.map(({ id, width, direction, props }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width, height: diagramEditorFrameHeight, overflow: "hidden" }}>
              <Tag id={id}>
                <DiagramEditor {...props} />
              </Tag>
            </div>
          ))}
        </div>
      ))}
      <Tagger apply={(root) => {
        for (const row of diagramEditorRows) {
          for (const { id } of row) {
            root.querySelector(`[data-testid="${id}"] .diagrams-iframe`)?.setAttribute("data-testid", `${id}-canvas`);
          }
        }
      }} />
    </div>
  );
}

function SwitchFixture() {
  const [xml, setXml] = useState(diagramEditorSwitch.initial);
  const [current, setCurrent] = useState(false);
  const ref = useRef<{ getXml: () => string } | null>(null);
  const enterpriseMode = useEnterpriseMode();
  useLayoutEffect(() => {
    const policy = useEnterprisePolicyStore.getState();
    useEnterprisePolicyStore.setState({ status: "known", enterpriseMode: false });
    return () => useEnterprisePolicyStore.setState({ status: policy.status, enterpriseMode: policy.enterpriseMode });
  }, []);
  return (
    <div style={{ width: 420 }}>
      <div className="flex gap-2" data-xml-current={current}>
        <Button data-testid="diagram-editor-switch" onClick={() => setXml(diagramEditorSwitch.next)}>Switch file</Button>
        <Button data-testid="diagram-editor-read" onClick={() => setCurrent(ref.current?.getXml() === xml)}>Read XML</Button>
        <Button data-testid="diagram-editor-revoke" onClick={() => useEnterprisePolicyStore.setState({ enterpriseMode: true })}>Block external editor</Button>
      </div>
      <div data-testid="diagram-editor-switched" style={{ height: 400 }}>
        {!enterpriseMode ? <DiagramEditor ref={ref} xml={xml} /> : null}
      </div>
      <Tagger apply={(root) => root.querySelector('[data-testid="diagram-editor-switched"] .diagrams-iframe')?.setAttribute("data-testid", "diagram-editor-switched-canvas")} />
    </div>
  );
}

function PolicyFixture() {
  useLayoutEffect(() => {
    const policy = useEnterprisePolicyStore.getState();
    useEnterprisePolicyStore.setState({ status: "known", enterpriseMode: true });
    return () => useEnterprisePolicyStore.setState({ status: policy.status, enterpriseMode: policy.enterpriseMode });
  }, []);
  return (
    <div style={{ width: 420 }}>
      {diagramEditorPolicyCases.map(({ id, enterpriseMode }) => (
        <div data-testid={`${id}-frame`} style={{ height: 400 }} key={id}>
          <PolicyFrame id={id} confirmed={enterpriseMode !== undefined} />
        </div>
      ))}
    </div>
  );
}

function PolicyFrame({ id, confirmed }: { id: string; confirmed: boolean }) {
  const enterprise = useEnterpriseMode();
  const known = useEnterprisePolicyStore((state) => state.status === "known");
  return <div data-testid={id} className="h-full w-full">{confirmed && known && !enterprise ? <DiagramEditor xml="<mxfile/>" /> : null}</div>;
}
