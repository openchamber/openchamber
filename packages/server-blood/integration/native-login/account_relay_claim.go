package main

import (
	"context"
	"encoding/json"
	"strconv"
	"sync"
	"time"

	"ocplace/plat"
)

// Main's claimRelay: the account learns which server id this machine answers
// as, so its other machines know whom they connect to. The key that defines
// the id signs the claim. One claim runs at a time and never holds loginMu.
const claimRetryMS = int64(5 * time.Minute / time.Millisecond)

var claimHeld struct {
	sync.Mutex
	token, server, state string
	at                   int64
	running              bool
}

type claimFacts struct {
	Server *string `json:"relayServerId"`
	State  string  `json:"relayClaim"`
}

// The answer for the stored record. The caller holds loginMu.
func (o *loginOwner) claimed() claimFacts {
	claimHeld.Lock()
	defer claimHeld.Unlock()
	if claimHeld.token == o.row.Token && claimHeld.state != "" {
		server := claimHeld.server
		return claimFacts{&server, claimHeld.state}
	}
	var saved claimFacts
	if json.Unmarshal(o.row.Machine, &saved) != nil || saved.Server == nil || saved.State != "claimed" && saved.State != "conflict" {
		return claimFacts{nil, "none"}
	}
	return saved
}

// After a heartbeat the service accepted. The caller holds loginMu.
func (o *loginOwner) claim() {
	facts := o.claimed()
	files, api, token, device := o.files, o.api, o.row.Token, o.row.Device
	claimHeld.Lock()
	defer claimHeld.Unlock()
	if claimHeld.running {
		return
	}
	last := int64(0)
	if claimHeld.token == token {
		last = claimHeld.at
	}
	claimHeld.running = true
	go func() {
		server, state := "", ""
		defer func() {
			_ = recover()
			claimHeld.Lock()
			defer claimHeld.Unlock()
			claimHeld.running = false
			if state != "" {
				claimHeld.token, claimHeld.server, claimHeld.state, claimHeld.at = token, server, state, parityNow().UnixMilli()
			}
		}()
		server, state = claimServer(files, api, token, device, facts, last)
	}()
}

func claimServer(files loginFiles, api, token, device string, facts claimFacts, last int64) (string, string) {
	dir := files.directory()
	if dir == nil {
		return "", ""
	}
	defer dir.Close()
	root, err := plat.Root(int(dir.Fd()))
	if err != nil {
		return "", ""
	}
	defer root.Close()
	// A server without an identity yet has nothing to claim. It never gets
	// one here: the launcher decides which id this server answers as.
	store, err := relayRead(root, pushIdentityFile)
	if err != nil {
		return "", ""
	}
	key, err := relayPair(store["signingKey"])
	if err != nil {
		return "", ""
	}
	server, now := relayIdentity(key), parityNow().UnixMilli()
	if facts.Server != nil && *facts.Server == server &&
		(facts.State == "claimed" || facts.State == "conflict" && last != 0 && now-last < claimRetryMS) {
		return "", ""
	}
	raw, err := relaySignature(key, strconv.FormatInt(now, 10)+".claim."+server+"."+device)
	var signed struct{ Sig string }
	if err != nil || json.Unmarshal(raw, &signed) != nil || !(&machineAccount{files: files, api: api, account: "", token: token}).holds() {
		return "", ""
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	status, answer, err := loginHTTP(ctx, api, token, "POST", "/v1/instances/self/relay-claim",
		pageJSON(map[string]any{"publicKeyJwk": pushJWK(key), "ts": now, "sig": signed.Sig}))
	var reply struct{ RelayServerID string }
	switch {
	case err != nil:
		return "", ""
	case status == 409:
		return server, "conflict"
	case status == 200 && json.Unmarshal(answer, &reply) == nil && reply.RelayServerID != "":
		return reply.RelayServerID, "claimed"
	}
	return "", ""
}
