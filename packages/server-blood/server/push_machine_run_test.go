package main

import (
	"slices"
	"testing"
)

func TestMachineCommandHidesTheServer(t *testing.T) {
	got := machineEnvironment([]string{
		"PATH=/usr/bin", "SSH_AUTH_SOCK=/agent", "OPENCHAMBER_LOCAL_TOKEN=x", "OPENCHAMBER_LOCAL_UI_PASSWORD=x",
		"OPENCHAMBER_UI_PASSWORD=x", "OPENCODE_JWT_SECRET=x", "LD_LIBRARY_PATH=/app/lib",
		"OPENCHAMBER_LOCAL_LIBRARY_PATH=/opt/cuda/lib", "openchamber_ui_password=x",
	})
	want := []string{"PATH=/usr/bin", "SSH_AUTH_SOCK=/agent", "LD_LIBRARY_PATH=/opt/cuda/lib"}
	if !slices.Equal(got, want) {
		t.Fatalf("got %q", got)
	}
}
