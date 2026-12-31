package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"reflect"
	"testing"
)

// Each request gets a fresh VM without the sealed JS engine descriptor.
func TestWorkflowResume(t *testing.T) {
	const vm = "/native/oc-workflow-vm"
	if _, err := os.Stat(vm); os.IsNotExist(err) {
		t.Skip("set OC_TEST_WORKFLOW_VM to the dev oc-workflow-vm")
	}
	const meta = `export const meta={name:"probe",description:"Resume"};`
	type object = map[string]any
	req := object{"runId": "wf_probe", "steps": []object{}, "answers": []object{}, "args": object{"rows": []int{1, 0, 3}}}
	invoke := func(op, kind string) object {
		t.Helper()
		req["op"] = op
		body, err := json.Marshal(req)
		if err != nil {
			t.Fatal(err)
		}
		cmd := exec.CommandContext(t.Context(), vm)
		cmd.Env = []string{"PATH=/nonexistent", "HOME=/nonexistent"}
		cmd.Stdin = bytes.NewReader(body)
		out, err := cmd.Output()
		if err != nil {
			t.Fatal(err)
		}
		var frame object
		if json.Unmarshal(out, &frame) != nil || frame["kind"] != kind {
			t.Fatalf("%s: expected %s, got %v (%v)", op, kind, frame["kind"], frame["error"])
		}
		if kind == "error" {
			for _, k := range []string{"calls", "changes", "snapshot"} {
				if v := frame[k]; v != nil && v != "" && !reflect.DeepEqual(v, []any{}) {
					t.Fatalf("rejected request emitted %s", k)
				}
			}
		}
		return frame
	}
	req["script"] = meta + `const f=x=>x+1; await ask("Keep?"); return f(4);`
	invoke("check", "error")
	invoke("run", "error")
	req["script"] = meta + `for(const n of args.rows) {
		if(n>0) {
			const x=step("count",()=>n*3);
			log(x);
			const a=await ask("Keep?");
			log(a.note);
		}
	} return "finished";`
	var history []object
	var logs []any
	digest := sha256.Sum256([]byte(`["Keep?",null]`))
	for i, note := range []string{"A", "B"} {
		frame := invoke("run", "park")
		saved := frame["snapshot"].(string)
		var native object
		if json.Unmarshal([]byte(saved), &native) != nil || native["nativeWorkflow"] != float64(1) {
			t.Fatal("expected native checkpoint")
		}
		delete(frame, "snapshot")
		calls := frame["calls"].([]any)
		call := fmt.Sprintf("wf_probe:%d", 6+i*8)
		if len(calls) != 1 || calls[0].(object)["call"] != call || calls[0].(object)["payload"].(object)["occurrence"] != float64(i+1) {
			t.Fatal("wrong question identity")
		}
		key := fmt.Sprintf("ask-%x-%d", digest[:12], i+1)
		history = append(history, object{"op": "ask", "key": key, "call": call, "fork": nil})
		for _, raw := range frame["changes"].([]any) {
			change := raw.(object)
			switch change["type"] {
			case "step":
				step := change["step"].(object)
				start := step["startedAt"].(float64)
				if start <= 0 || step["endedAt"].(float64) < start || step["result"] != float64(3+i*6) {
					t.Fatal("wrong step result or clock")
				}
				req["steps"] = append(req["steps"].([]object), step)
			case "log":
				logs = append(logs, change["message"])
			default:
				t.Fatal("unexpected effect")
			}
		}
		if len(req["steps"].([]object)) != i+1 {
			t.Fatal("missing or duplicate step")
		}
		req["snapshot"], req["history"] = saved, []object{}
		invoke("project", "error")
		req["history"] = history
		export := invoke("project", "projected")["snapshot"].(string)
		var format object
		if json.Unmarshal([]byte(export), &format) != nil || format["format"] != float64(5) {
			t.Fatal("bad export")
		}
		delete(req, "history")
		args := req["args"]
		req["snapshot"], req["args"] = export, object{"rows": []int{9}}
		invoke("run", "error")
		req["args"] = args
		frame["changes"] = []any{}
		for _, snapshot := range []string{saved, export} {
			req["snapshot"] = snapshot
			retry := invoke("run", "park")
			var native object
			if json.Unmarshal([]byte(retry["snapshot"].(string)), &native) != nil || native["nativeWorkflow"] != float64(1) {
				t.Fatal("retry did not return a native checkpoint")
			}
			delete(retry, "snapshot")
			if !reflect.DeepEqual(frame, retry) {
				t.Fatal("retry repeated an effect or changed the question")
			}
		}
		req["answers"] = append(req["answers"].([]object), object{"call": call, "value": object{"choice": nil, "note": note}})
	}
	end := invoke("run", "done")
	if end["value"] != "finished" || !reflect.DeepEqual(logs, []any{"3", "A", "9"}) ||
		!reflect.DeepEqual(end["changes"], []any{object{"type": "log", "message": "B"}}) {
		t.Fatal("answers or effects out of order")
	}
}
