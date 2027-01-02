package main

import (
	"encoding/json"
	"os"
	"testing"
)

func TestWebRecord(t *testing.T) {
	l := locator{Port: 4750, Parent: 11, PID: 12, Host: "0.0.0.0", LaunchMode: "daemon", Protected: true}
	settings := map[string]string{"OPENCODE_PORT": "1"}
	raw, err := webRecordText(l, launch{Password: "a<b", Settings: settings}, `C:\u`, 5)
	want := "{\n  \"port\": 4750,\n  \"host\": \"0.0.0.0\",\n  \"launchMode\": \"daemon\",\n  \"uiPassword\": \"a<b\",\n  \"hasUiPassword\": true,\n  \"apiOnly\": false,\n  \"startedAt\": 5,\n  \"launchEnv\": {\n    \"OPENCHAMBER_DATA_DIR\": \"C:\\\\u\",\n    \"OPENCODE_PORT\": \"1\"\n  }\n}"
	if err != nil || string(raw) != want {
		t.Fatalf("%v\n%s", err, raw)
	}
	raw, _ = webRecordText(l, launch{Password: "secret", File: `C:\pw`, Settings: settings}, "", 5)
	var rec legacyRecord
	if json.Unmarshal(raw, &rec) != nil || rec.UiPassword != "" || !rec.HasUiPassword || rec.LaunchEnv["OPENCHAMBER_UI_PASSWORD_FILE"] != `C:\pw` {
		t.Fatalf("a password from a file is kept as its path only\n%s", raw)
	}

	i := installation{profile: t.TempDir()}
	i.writeWebRecord(l, launch{})
	pid, record := i.webPaths(l.Port)
	next := l
	next.Parent = 99
	i.removeWebRecord(next)
	if _, err := os.Stat(record); err != nil {
		t.Fatal("the record of another server was removed")
	}
	i.removeWebRecord(l)
	for _, path := range []string{pid, record} {
		if _, err := os.Stat(path); !os.IsNotExist(err) {
			t.Fatalf("%s is left", path)
		}
	}
}
