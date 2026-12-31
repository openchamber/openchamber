package main

import (
	"context"
	"ocplace/plat"
	"os"
	"testing"
)

// Run in a private Windows profile with and without HKLM\SOFTWARE\GitForWindows.
func TestTransferGit(t *testing.T) {
	want := os.Getenv("OC_TEST_EXPECTED_GIT")
	if want == "" {
		t.Skip("requires a controlled machine installation")
	}
	cmd := plat.Command(context.Background(), plat.Git, "--version")
	if cmd.Path != want {
		t.Fatalf("transfer resolved %q, want %q", cmd.Path, want)
	}
}
