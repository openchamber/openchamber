function diagram(label: string) {
  return `<mxfile><diagram id="fixture" name="${label}"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="2" value="${label}" vertex="1" parent="1"><mxGeometry x="30" y="35" width="240" height="56" as="geometry"/></mxCell></root></mxGraphModel></diagram></mxfile>`;
}

const sample = diagram("Release checklist");

type DiagramEditorState = {
  id: string;
  row: number;
  width: number;
  direction: "ltr" | "rtl";
  props: { xml: string; readOnly?: boolean; className?: string };
};

export const diagramEditorStates: readonly DiagramEditorState[] = [
  { id: "diagram-editor-editable", row: 0, width: 410, direction: "ltr", props: { xml: sample } },
  { id: "diagram-editor-empty", row: 0, width: 410, direction: "ltr", props: { xml: "" } },
  { id: "diagram-editor-read-only", row: 0, width: 400, direction: "ltr", props: { xml: sample, readOnly: true } },
  {
    id: "diagram-editor-narrow-rtl", row: 1, width: 260, direction: "rtl",
    props: { xml: diagram("مراجعة قائمة التحقق من الإصدار قبل نشر التحديث لجميع المستخدمين"), className: "overflow-hidden" },
  },
  { id: "diagram-editor-invalid", row: 1, width: 410, direction: "ltr", props: { xml: "<mxfile><diagram>" } },
];

export const diagramEditorRows = [0, 1].map((row) => diagramEditorStates.filter((state) => state.row === row));
export const diagramEditorFrameHeight = 400;
export const diagramEditorPolicyCases = [
  { id: "diagram-editor-policy-blocked", enterpriseMode: true },
  { id: "diagram-editor-policy-unknown", enterpriseMode: undefined },
] as const;

export const diagramEditorSwitch = {
  initial: sample,
  next: diagram("Updated checklist"),
};
