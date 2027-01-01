package main

import (
	"bytes"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"encoding/json"
	"errors"
	"os"
	"os/exec"
	"strings"
	"time"
)

const commandOutput = 1 << 20

// ssh runs programs of the person, such as a ProxyCommand. They must not see the
// passwords and tokens of this server, nor load its libraries.
func machineEnvironment(own []string) []string {
	var env []string
	library := ""
	for _, line := range own {
		name, value, _ := strings.Cut(line, "=")
		upper := strings.ToUpper(name)
		if upper == "OPENCHAMBER_LOCAL_LIBRARY_PATH" {
			library = value
		}
		if strings.HasPrefix(upper, "OPENCHAMBER_") || upper == "OPENCODE_JWT_SECRET" || upper == "LD_LIBRARY_PATH" {
			continue
		}
		env = append(env, line)
	}
	if library != "" {
		env = append(env, "LD_LIBRARY_PATH="+library)
	}
	return env
}

// One command on a machine over ssh, for adding it.
func machineRun(in relayFrame) ([]byte, error) {
	var ask struct {
		Args []string
		Ms   int64
	}
	if !controlAllowed(in.Content) || json.Unmarshal(in.Body, &ask) != nil || len(ask.Args) == 0 || ask.Ms <= 0 {
		return nil, badPush
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Duration(ask.Ms)*time.Millisecond)
	defer cancel()
	cmd := exec.CommandContext(ctx, "ssh", ask.Args...)
	hideMachineCommand(cmd)
	cmd.Env = machineEnvironment(os.Environ())
	// A shared ssh connection stays behind and keeps the pipes open.
	cmd.WaitDelay = time.Second
	out, said := &cutText{}, &cutText{}
	cmd.Stdout, cmd.Stderr = out, said
	err := cmd.Run()
	if errors.Is(err, exec.ErrWaitDelay) && cmd.ProcessState.Success() {
		err = nil
	}
	answer := map[string]any{"ok": err == nil, "out": out.String(), "said": said.String()}
	if err != nil {
		answer["error"] = "Command failed: ssh " + strings.Join(ask.Args, " ")
		if errors.Is(err, exec.ErrNotFound) {
			answer["error"] = "spawn ssh ENOENT"
		}
	}
	return json.Marshal(answer)
}

type cutText struct{ bytes.Buffer }

func (c *cutText) Write(p []byte) (int, error) {
	if room := commandOutput/2 - c.Len(); room > 0 {
		c.Buffer.Write(p[:min(room, len(p))])
	}
	return len(p), nil
}

// A compact link carries only half of the relay key.
func machineKey(in relayFrame) ([]byte, error) {
	raw, err := url64.DecodeString(in.Key)
	if err != nil {
		return nil, err
	}
	x, y := elliptic.UnmarshalCompressed(elliptic.P256(), raw)
	if x == nil {
		return nil, badPush
	}
	return json.Marshal(pushJWK(&ecdsa.PrivateKey{PublicKey: ecdsa.PublicKey{Curve: elliptic.P256(), X: x, Y: y}}))
}
