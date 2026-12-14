export type RecoveryKitPanelState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  copyFails?: boolean;
  props: {
    kit: string;
    kind: 'setup' | 'new-kit';
    email: string;
    busy: boolean;
    error: string | null;
  };
};

export const recoveryKitPanelStates: readonly RecoveryKitPanelState[] = [
  { id: "recovery-kit-panel-setup", width: 480, direction: "ltr", props: {"kit": "K7Q2-M9XD-4RTW-P8NB-Z3HC-6FJY-V2LS-Q5GE-T8KU-R4WA", "kind": "setup", "email": "bo@example.com", "busy": false, "error": null} },
  { id: "recovery-kit-panel-new-kit", width: 480, direction: "ltr", props: {"kit": "K7Q2-M9XD-4RTW-P8NB-Z3HC-6FJY-V2LS-Q5GE-T8KU-R4WA", "kind": "new-kit", "email": "bo@example.com", "busy": false, "error": null} },
  { id: "recovery-kit-panel-busy", width: 480, direction: "ltr", props: {"kit": "K7Q2-M9XD-4RTW-P8NB-Z3HC-6FJY-V2LS-Q5GE-T8KU-R4WA", "kind": "setup", "email": "bo@example.com", "busy": true, "error": null} },
  { id: "recovery-kit-panel-wrong-check", width: 480, direction: "ltr", props: {"kit": "K7Q2-M9XD-4RTW-P8NB-Z3HC-6FJY-V2LS-Q5GE-T8KU-R4WA", "kind": "setup", "email": "bo@example.com", "busy": false, "error": "Those are not the last four characters. Check the kit you saved."} },
  { id: "recovery-kit-panel-error-long", width: 480, direction: "ltr", props: {"kit": "K7Q2-M9XD-4RTW-P8NB-Z3HC-6FJY-V2LS-Q5GE-T8KU-R4WA", "kind": "new-kit", "email": "bo@example.com", "busy": false, "error": "The server refused the confirmation because the kit expired while this page was open for a long time. Start again for a new one."} },
  { id: "recovery-kit-panel-narrow", width: 240, direction: "ltr", props: {"kit": "K7Q2-M9XD-4RTW-P8NB-Z3HC-6FJY-V2LS-Q5GE-T8KU-R4WA", "kind": "new-kit", "email": "bo@example.com", "busy": false, "error": null} },
  { id: "recovery-kit-panel-rtl", width: 480, direction: "rtl", props: {"kit": "K7Q2-M9XD-4RTW-P8NB-Z3HC-6FJY-V2LS-Q5GE-T8KU-R4WA", "kind": "setup", "email": "bo@example.com", "busy": false, "error": "Those are not the last four characters. Check the kit you saved."} },
  { id: "recovery-kit-panel-copy-unavailable", width: 480, direction: "ltr", copyFails: true, props: {"kit": "K7Q2-M9XD-4RTW-P8NB-Z3HC-6FJY-V2LS-Q5GE-T8KU-R4WA", "kind": "setup", "email": "bo@example.com", "busy": false, "error": null} },
];
