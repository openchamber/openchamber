package main

import (
	"context"
	"encoding/json"
	"time"
)

func pageClosed(status string) bool {
	return status == "answered" || status == "cancelled" || status == "expired"
}

func pageState(raw []byte, id string) ([]byte, bool) {
	var s struct{ ShareID, Status string }
	if json.Unmarshal(raw, &s) != nil || s.ShareID != id || !(pageClosed(s.Status) || s.Status == "open" || s.Status == "missing") {
		return nil, false
	}
	return raw, true
}

func (a *managedPages) Relay(p pageProof, op, id string, body json.RawMessage) ([]byte, bool) {
	l, ok := pageAccountAcquire()
	if !ok {
		return nil, false
	}
	defer l.Close()
	if !a.check(l, p, false) || (p.SessionID == "") != (op == "inbox" || op == "share" || op == "answer") ||
		(op != "inbox" && len(pageBytes(id)) != 16) {
		return nil, false
	}
	method, path, timeout := "POST", "/a/"+id, 30*time.Second
	var payload []byte
	var upload struct {
		ShareID   string
		ExpiresAt int64
	}
	switch op {
	case "post":
		if json.Unmarshal(body, &upload) != nil || upload.ShareID != id || upload.ExpiresAt <= 0 {
			return nil, false
		}
		path, payload, timeout = "/a", body, 5*time.Minute
	case "state":
		path, payload = "/a/states", pageJSON(pageObject{"ids": []string{id}})
	case "withdraw":
		path, payload = path+"/close", []byte(`{"ifUnanswered":true}`)
	case "ack":
		path, payload = path+"/close", []byte(`{}`)
	case "inbox":
		if id != "" {
			return nil, false
		}
		method, path = "GET", "/a/inbox"
	case "share":
		method = "GET"
	case "answer":
		var signed struct{ Answer, Signature, DeviceID string }
		if json.Unmarshal(body, &signed) != nil || signed.DeviceID != p.Machine || len(pageBytes(signed.Signature)) != 64 ||
			len(pageBytes(signed.Answer)) < 29 {
			return nil, false
		}
		path, payload = path+"/answer", pageJSON(pageObject{"answer": signed.Answer, "signature": signed.Signature, "deviceId": signed.DeviceID})
	default:
		return nil, false
	}
	ctx, cancel := context.WithTimeout(l.ctx, timeout)
	defer cancel()
	if !a.check(l, p, false) {
		return nil, false
	}
	status, data, err := l.Relay(ctx, method, path, payload)
	if err != nil || !a.check(l, p, false) {
		return nil, false
	}
	if status < 200 || status >= 300 {
		if op == "share" && status == 404 {
			return []byte(`{"gone":"missing"}`), true
		}
		var refusal struct {
			Error, Code, Status string
			State               json.RawMessage
		}
		if json.Unmarshal(data, &refusal) != nil {
			return nil, false
		}
		code := refusal.Error
		if code == "" {
			code = refusal.Code
		}
		switch {
		case op == "post" && status == 409 && code == "share_exists":
			return pageJSON(pageObject{"shareId": id, "expiresAt": upload.ExpiresAt}), true
		case op == "withdraw" && status == 409 && refusal.Error == "answered":
			return pageState(refusal.State, id)
		case op == "share" && status == 410 && pageClosed(refusal.Status):
			return pageJSON(pageObject{"gone": refusal.Status}), true
		case op == "answer" && status == 409:
			for _, reason := range []string{"answered", "expired", "cancelled"} {
				if refusal.Status == reason || code == reason {
					return pageJSON(pageObject{"ok": false, "status": reason}), true
				}
			}
		}
		return nil, false
	}
	switch op {
	case "state":
		var batch struct{ States []json.RawMessage }
		if json.Unmarshal(data, &batch) != nil {
			return nil, false
		}
		for _, row := range batch.States {
			if raw, valid := pageState(row, id); valid {
				return raw, true
			}
		}
	case "withdraw", "ack":
		return pageState(data, id)
	case "post":
		var sent struct {
			ShareID   string
			ExpiresAt *int64
		}
		if json.Unmarshal(data, &sent) == nil && sent.ShareID == id && sent.ExpiresAt != nil {
			return data, true
		}
	case "answer":
		var reply struct{ OK bool }
		if json.Unmarshal(data, &reply) == nil && reply.OK {
			return []byte(`{"ok":true}`), true
		}
	case "inbox":
		var inbox struct{ Shares []json.RawMessage }
		if json.Unmarshal(data, &inbox) == nil && inbox.Shares != nil {
			return data, true
		}
	case "share":
		var share struct {
			Document, Wrap, FromAccountID, Status, Kind string
			WantsAnswer                                 *bool
			ExpiresAt                                   *int64
			Manifest                                    struct{ Context, Digest, Signature, DeviceID string }
		}
		if json.Unmarshal(data, &share) == nil && share.FromAccountID != "" && share.Status != "" && share.WantsAnswer != nil &&
			share.ExpiresAt != nil && share.Kind != "" && share.Manifest.DeviceID != "" && len(pageBytes(share.Document)) > 0 &&
			len(pageBytes(share.Wrap)) > 0 && len(pageBytes(share.Manifest.Context)) > 0 &&
			len(pageBytes(share.Manifest.Digest)) == 32 && len(pageBytes(share.Manifest.Signature)) == 64 {
			return data, true
		}
	}
	return nil, false
}
