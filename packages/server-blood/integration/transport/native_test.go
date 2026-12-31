package main

import (
	"net/http"
	"os"
	"os/exec"
	"syscall"
	"testing"
	"time"
)

const nativeBase = "http://127.0.0.1:47891"

func startNative(t *testing.T, root, profile, token string, env ...string) func() {
	t.Helper()
	cmd := exec.Command("/native/server", "--port", "47891")
	cmd.Dir = root
	cmd.Stderr = os.Stderr
	cmd.Env = append(os.Environ(), "LD_LIBRARY_PATH=/native/lib:/kit", "OPENCHAMBER_LOCAL_DIRECTORY="+root,
		"OPENCHAMBER_LOCAL_PROFILE="+profile, "OPENCHAMBER_LOCAL_TOKEN="+token)
	cmd.Env = append(cmd.Env, env...)
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	stop := func() {
		if cmd.ProcessState == nil {
			if err := cmd.Process.Signal(syscall.SIGTERM); err != nil {
				t.Error(err)
			}
			if err := cmd.Wait(); err != nil {
				t.Error(err)
			}
		}
	}
	t.Cleanup(stop)
	client := http.Client{Timeout: 3 * time.Second}
	for i := 0; i < 100; i++ {
		if res, err := client.Get(nativeBase + "/"); err == nil {
			res.Body.Close()
			return stop
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatal("server did not start")
	return nil
}
