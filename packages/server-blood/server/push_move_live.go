package main

import (
	"bytes"
	"encoding/json"
	"encoding/json/jsontext"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"
)

// Filled only from the managed child by Blood, outside the signed payload.
type moveCore struct {
	PID  int
	Port uint16
	Auth string
}

func (c moveCore) managed() bool {
	return c.PID > 0 && c.Port != 0 && strings.HasPrefix(c.Auth, "Basic ") && len(c.Auth) > 6
}

func (ctx moveContext) coreCall(method, path string, body json.RawMessage) (json.RawMessage, int, error) {
	if !ctx.Core.managed() {
		return nil, 0, moveUnavailable
	}
	req, err := http.NewRequest(method, "http://127.0.0.1:"+strconv.Itoa(int(ctx.Core.Port))+path, bytes.NewReader(body))
	if err != nil {
		return nil, 0, moveUnavailable
	}
	req.Header.Set("Authorization", ctx.Core.Auth)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	client := http.Client{Timeout: 4 * time.Second, Transport: &http.Transport{DisableKeepAlives: true, DisableCompression: true}, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	res, err := client.Do(req)
	if err != nil {
		return nil, 0, moveUnavailable
	}
	defer res.Body.Close()
	if res.StatusCode == 404 || res.StatusCode == 204 {
		return nil, res.StatusCode, nil
	}
	data, err := io.ReadAll(io.LimitReader(res.Body, (32<<20)+1))
	var out struct{ Data json.RawMessage }
	if err != nil || len(data) > 32<<20 || res.StatusCode != 200 || !jsontext.Value(data).IsValid() || json.Unmarshal(data, &out) != nil || out.Data == nil {
		return nil, res.StatusCode, moveUnavailable
	}
	return out.Data, 200, nil
}

func (ctx moveContext) idle(session string) bool {
	data, status, err := ctx.coreCall("GET", "/api/session/active", nil)
	var active map[string]json.RawMessage
	if err != nil || status != 200 || json.Unmarshal(data, &active) != nil || active == nil || active[session] != nil {
		return false
	}
	for _, path := range []string{"/api/session?parentID=" + session + "&limit=1", "/api/session/" + session + "/inbox"} {
		data, status, err = ctx.coreCall("GET", path, nil)
		var rows []json.RawMessage
		if err != nil || status != 200 || json.Unmarshal(data, &rows) != nil || rows == nil || len(rows) != 0 {
			return false
		}
	}
	return true
}

func moveCheckoutDigest(ctx moveContext, plan json.RawMessage) string {
	return moveDigest(moveJSON([]any{ctx.Directory, ctx.Dev, ctx.Inode, plan}))
}

func (ctx moveContext) checkout() (json.RawMessage, error) {
	repo, err := moveRepo(ctx)
	if err != nil {
		return nil, err
	}
	defer repo.close()
	return movePlan(ctx, repo)
}

func (ctx moveContext) export(session string) (json.RawMessage, error) {
	if !ctx.idle(session) {
		return nil, moveConflict
	}
	data, status, err := ctx.coreCall("GET", "/api/experimental/session/"+session+"/export", nil)
	var snapshot struct {
		Info struct {
			ID       string
			ParentID *string
			Location struct{ Directory string }
		}
		Messages []json.RawMessage
	}
	if err != nil || status != 200 || json.Unmarshal(data, &snapshot) != nil || snapshot.Info.ID != session || snapshot.Info.ParentID != nil || moveCorePath(snapshot.Info.Location.Directory, ctx.Directory) != ctx.Directory || snapshot.Messages == nil {
		return nil, moveUnavailable
	}
	return data, nil
}

func (ctx moveContext) imported(session, op, digest string) (bool, error) {
	data, status, err := ctx.coreCall("GET", "/api/session/"+session, nil)
	if err != nil {
		return false, err
	}
	if status == 404 {
		return false, nil
	}
	var row struct {
		ID       string
		Location struct{ Directory string }
		Metadata struct {
			OpenChamber struct {
				MovedFrom struct{ Operation, Digest string }
			}
		}
	}
	if json.Unmarshal(data, &row) != nil || row.ID != session || moveCorePath(row.Location.Directory, ctx.Directory) != ctx.Directory || row.Metadata.OpenChamber.MovedFrom.Operation != op || row.Metadata.OpenChamber.MovedFrom.Digest != digest {
		return false, moveConflict
	}
	return true, nil
}

func (ctx moveContext) remove(session string) error {
	if !ctx.idle(session) {
		return moveConflict
	}
	_, status, err := ctx.coreCall("DELETE", "/api/session/"+session, nil)
	if err != nil || status != 204 {
		return moveUnavailable
	}
	_, status, err = ctx.coreCall("GET", "/api/session/"+session, nil)
	if err != nil || status != 404 {
		return moveUnavailable
	}
	return nil
}

// Keep the profile lock across the entire step. Separate journal writes
// bracket each Core mutation, including a retry after an interrupted call.
func moveLive(dir int, ctx moveContext, action, session, op string, fields map[string]json.RawMessage) (json.RawMessage, error) {
	var entry moveEntry
	var job ownerJob
	local := ctx.Owner == ctx.Server
	source := action == "capture" || action == "validate" || action == "delete-source" || action == "release-source"
	if action == "delete-source" {
		var destination ownerDestination
		if json.Unmarshal(fields["destination"], &destination) != nil || !moveSessionID.MatchString(destination.Session) || destination.Session == session || destination.Directory == "" ||
			!local && (destination.Node != nil || destination.Key != nil) {
			return nil, moveInvalid
		}
		if !local {
			job.Destination = &destination
		}
	}
	err := moveJournal(dir, func(s *moveState) error {
		if raw := s.Participants[op]; raw != nil {
			if json.Unmarshal(raw, &entry) != nil || entry.Session != session || entry.Owner != ctx.Owner || entry.Rollback != nil {
				return moveConflict
			}
		}
		if local {
			if json.Unmarshal(s.Jobs[op], &job) != nil ||
				source && (job.Session != session || job.Source != "local" || job.SourceServer != ctx.Server) ||
				!source && (job.Copy != session || job.Target != "local" || job.TargetServer != ctx.Server ||
					(action == "publish-target") != (job.Phase == "commit" && job.Durable)) {
				return moveUnavailable
			}
		}
		if action == "capture" {
			if local && job.Phase != "locking" || entry.Phase != "" || ctx.SessionID != session || s.Redirects[session] != nil {
				return moveConflict
			}
			for _, raw := range s.Participants {
				var other moveEntry
				if json.Unmarshal(raw, &other) != nil || other.Session == session && other.Phase != "released" && other.Phase != "discarded" {
					return moveConflict
				}
			}
			if moveFence(dir, session) != nil {
				return moveConflict
			}
			entry = moveEntry{Session: session, Owner: ctx.Owner, Phase: "source", Directory: ctx.Directory}
			s.Participants[op] = moveJSON(entry)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	save := func(phase string) error {
		entry.Session, entry.Owner, entry.Phase = session, ctx.Owner, phase
		if phase == "released" || phase == "discarded" || phase == "deleted" {
			entry = moveEntry{Session: session, Owner: ctx.Owner, Phase: phase}
		}
		return moveJournal(dir, func(s *moveState) error {
			s.Participants[op] = moveJSON(entry)
			if phase == "deleted" {
				s.Redirects[session] = moveJSON(job.Destination)
			}
			return nil
		})
	}
	ok := moveJSON(ownerObject{"ok": true})
	if action == "release-source" {
		if job.Phase == "commit" || entry.Phase != "" && entry.Phase != "source" && entry.Phase != "released" {
			return nil, moveConflict
		}
		return ok, save("released")
	}
	if action == "discard-target" && (entry.Phase == "" || entry.Phase == "checkout-ready" || entry.Phase == "discarded") {
		return ok, save("discarded")
	}
	if action == "publish-target" && entry.Phase == "released" {
		return ok, nil
	}
	if action == "delete-source" && entry.Phase == "deleted" && (!local || job.Phase == "commit" && job.Durable) {
		return ok, nil
	}
	if entry.Directory != ctx.Directory {
		return nil, moveConflict
	}
	pin, err := moveStoreFile(ctx.Core.PID)
	if err != nil {
		return nil, moveUnavailable
	}
	if source {
		switch action {
		case "capture":
			var proof projectProof
			var raw string
			if json.Unmarshal(fields["hubProof"], &raw) != nil || json.Unmarshal([]byte(raw), &proof) != nil || proof.ID != ctx.Owner {
				return nil, moveUnavailable
			}
			plan, err := ctx.checkout()
			var head ownerObject
			if err != nil || json.Unmarshal(plan, &head) != nil || head["onRemote"] != true {
				return nil, moveWrongProject
			}
			exported, err := ctx.export(session)
			if err != nil || !pin.current() {
				return nil, moveUnavailable
			}
			entry.Digest, entry.Checkout = moveDigest(exported), moveCheckoutDigest(ctx, plan)
			if err := save("source"); err != nil {
				return nil, err
			}
			head["checkout"], head["projectRoot"], head["untracked"] = ctx.Directory, ctx.Directory, []string{}
			payload := moveJSON(ownerObject{"identity": ctx.Identity, "relative": "", "exported": exported, "digest": entry.Digest, "state": head, "origin": ownerObject{"serverId": ctx.Server, "label": "This computer"}})
			sealed, err := moveSeal(proof, "session-move-v2:capture:"+op, payload)
			if err != nil {
				return nil, moveUnavailable
			}
			return moveJSON(ownerObject{"sealed": sealed}), nil
		case "validate":
			var digest string
			if local && job.Phase != "staging" || entry.Phase != "source" || json.Unmarshal(fields["digest"], &digest) != nil || digest != entry.Digest {
				return nil, moveConflict
			}
			data, err := ctx.export(session)
			head, headErr := ctx.checkout()
			if err != nil || headErr != nil || moveCheckoutDigest(ctx, head) != entry.Checkout || moveDigest(data) != digest || !pin.current() {
				return nil, moveConflict
			}
			entry.Validated = true
			return ok, save("source")
		case "delete-source":
			if local && (job.Phase != "commit" || !job.Durable || job.Destination == nil || !bytes.Equal(moveJSON(fields["destination"]), moveJSON(job.Destination))) ||
				!local && !entry.Validated || entry.Phase != "source" && entry.Phase != "deleting" {
				return nil, moveConflict
			}
			_, status, err := ctx.coreCall("GET", "/api/session/"+session, nil)
			if err != nil {
				return nil, err
			}
			if status == 404 && entry.Phase == "deleting" {
				return ok, save("deleted")
			}
			data, err := ctx.export(session)
			if err != nil || entry.Digest != moveDigest(data) || !pin.current() {
				return nil, moveConflict
			}
			if err := save("deleting"); err != nil {
				return nil, err
			}
			if err := ctx.remove(session); err != nil {
				return nil, err
			}
			return ok, save("deleted")
		}
		return nil, moveUnavailable
	}
	switch action {
	case "stage":
		var sealed string
		if json.Unmarshal(fields["sealed"], &sealed) != nil {
			return nil, moveInvalid
		}
		raw, err := moveOpen(dir, ctx.Server, "session-move-v2:stage:"+op, sealed)
		if err != nil {
			return nil, moveInvalid
		}
		defer clear(raw)
		head, err := ctx.checkout()
		if err != nil || moveCheckoutDigest(ctx, head) != entry.Checkout {
			return nil, moveWrongProject
		}
		digest := moveDigest(raw)
		body, err := moveImportBody(raw, session, op, digest, ctx.Directory)
		if err != nil {
			return nil, err
		}
		exists, err := ctx.imported(session, op, digest)
		if err != nil {
			return nil, err
		}
		if entry.Phase == "checkout-ready" && !exists {
			entry.Digest = digest
			if err := save("importing"); err != nil {
				return nil, err
			}
		}
		if entry.Digest != digest || entry.Phase != "importing" && entry.Phase != "prepared" {
			return nil, moveConflict
		}
		if !exists {
			if entry.Phase != "importing" || !pin.current() {
				return nil, moveConflict
			}
			_, status, err := ctx.coreCall("POST", "/api/experimental/session/import", body)
			if err != nil || status != 200 {
				return nil, moveUnavailable
			}
		}
		if found, err := ctx.imported(session, op, digest); err != nil || !found || moveStoreCheckpoint(pin, session, op, digest) != nil {
			return nil, moveUnavailable
		}
		head, err = ctx.checkout()
		if err != nil || moveCheckoutDigest(ctx, head) != entry.Checkout {
			return nil, moveWrongProject
		}
		if err := save("prepared"); err != nil {
			return nil, err
		}
		return moveJSON(ownerObject{"operation": op, "sessionId": session, "digest": digest}), nil
	case "publish-target":
		if entry.Phase != "prepared" {
			return nil, moveConflict
		}
		if found, err := ctx.imported(session, op, entry.Digest); err != nil || !found || moveStoreCheckpoint(pin, session, op, entry.Digest) != nil {
			return nil, moveUnavailable
		}
		return ok, save("released")
	case "discard-target":
		if entry.Phase != "prepared" && entry.Phase != "importing" && entry.Phase != "discarding" {
			return nil, moveConflict
		}
		found, err := ctx.imported(session, op, entry.Digest)
		if err != nil {
			return nil, err
		}
		if found {
			if err := save("discarding"); err != nil {
				return nil, err
			}
			if !pin.current() || ctx.remove(session) != nil {
				return nil, moveUnavailable
			}
		}
		return ok, save("discarded")
	}
	return nil, moveUnavailable
}

func moveImportBody(raw json.RawMessage, session, op, digest, directory string) (json.RawMessage, error) {
	var data ownerObject
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.UseNumber()
	if decoder.Decode(&data) != nil {
		return nil, moveInvalid
	}
	info, _ := data["info"].(ownerObject)
	meta, _ := info["metadata"].(ownerObject)
	oc, _ := meta["openchamber"].(ownerObject)
	from, _ := oc["movedFrom"].(ownerObject)
	location, _ := data["location"].(ownerObject)
	original, _ := info["location"].(ownerObject)
	messages, _ := data["messages"].([]any)
	if len(data) != 3 || info["id"] != session || info["parentID"] != nil || from["operation"] != op || messages == nil || len(location) != 1 || location["directory"] != directory || original["directory"] != directory {
		return nil, moveInvalid
	}
	from["digest"] = digest
	return moveJSON(data), nil
}
