package main

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestJournal(t *testing.T) {
	const head = "HTTP/1.1 200 OK\r\n\r\n"
	m := setupJournal(head + `{"records":[null,{"at":1,"listener":false,"host":"example.invalid","port":443,"decision":"deny:test","secret":"omit"}],"dropped":-1,"since":{}}`)
	raw, _ := json.Marshal(m)
	if string(raw) != `{"dropped":0,"records":[{"at":"","decision":"","host":"","listener":"","port":0},{"at":"1","decision":"deny:test","host":"example.invalid","listener":"false","port":443}],"since":""}` {
		t.Fatal(string(raw))
	}
	for _, bad := range []string{"", head + "{", head + "{}", head + strings.Repeat("x", 1048577), "HTTP/1.1 503 Service Unavailable\r\n\r\n{}"} {
		if setupJournal(bad)["code"] != "gatekeeper_answer_unreadable" {
			t.Fatal("unreadable journal accepted")
		}
	}
	m = setupJournal(head + `{"records":[` + strings.Repeat(`{"port":1.5},`, 1000) + `null],"since":"` + strings.Repeat("a", 257) + `"}`)
	if len(m["records"].([]setupObject)) != 1000 || len(m["since"].(string)) != 256 {
		t.Fatal("journal bounds")
	}
}
