package main

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

// A relay that never answers must not hold up the end of the server.
func TestPushStopEndsSilentRelay(t *testing.T) {
	asked := make(chan struct{})
	done := make(chan struct{})
	relay := httptest.NewServer(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
		close(asked)
		select {
		case <-r.Context().Done():
		case <-done:
		}
	}))
	defer relay.Close()
	defer close(done)
	t.Setenv("OPENCHAMBER_PUSH_RELAY_URL", relay.URL+"/send")
	ended := make(chan pushResult, 1)
	go func() { ended <- pushOne(pushRequest{Path: "/v1/push/send", Body: []byte("{}")}) }()
	<-asked
	pushStop()
	select {
	case out := <-ended:
		if out.Reply != nil {
			t.Fatal("a cut request has an answer")
		}
	case <-time.After(3 * time.Second):
		t.Fatal("the send did not end")
	}
	if pushContext().Err() != nil {
		t.Fatal("later sends are cut too")
	}
}
