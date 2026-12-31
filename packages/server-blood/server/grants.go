package main

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"net/url"
	"regexp"
	"slices"
	"strings"
)

const placeRecordLimit = 128 * 1024

type placeWindow struct {
	ID       string `json:"id"`
	Upstream string `json:"upstream"`
}

func (w placeWindow) describe() map[string]string {
	return map[string]string{"id": w.ID, "kind": "domain", "upstream": w.Upstream, "url": "http://gatekeeper:8080/model/" + w.ID}
}

var placeDomain = regexp.MustCompile(`^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$`)
var placeWindowID = regexp.MustCompile(`^open-[0-9a-f]{12}$`)

func validPlaceUpstream(raw string) bool {
	u, err := url.Parse(raw)
	return err == nil && len(raw) <= 4096 && (u.Scheme == "https" || u.Scheme == "http") &&
		u.Hostname() != "" && u.User == nil && !strings.ContainsAny(raw, "\\ \t\r\n?#")
}

func (b placeBinding) validPolicy() bool {
	if len(b.Domains) > 200 || len(b.Windows) > 128 {
		return false
	}
	for i, domain := range b.Domains {
		if len(domain) > 253 || !placeDomain.MatchString(domain) || slices.Contains(b.Domains[:i], domain) {
			return false
		}
	}
	ids := map[string]bool{}
	for _, w := range b.Windows {
		if !placeWindowID.MatchString(w.ID) || ids[w.ID] || !validPlaceUpstream(w.Upstream) {
			return false
		}
		ids[w.ID] = true
	}
	return true
}

func (b placeBinding) network() map[string]any {
	return map[string]any{"mode": "allowlist", "domains": append([]string{}, b.Domains...)}
}

// Use the pinned gate ID and the web channel's fixed curl argv. Only the
// double-quoted JSON payload changes. Never send a control request to Space.
func (h *placeHandle) control(path string, payload any) ([]byte, string) {
	args := h.commands["network"]
	if !placeHex.MatchString(h.Gate) || h.Gate == h.Space || len(args) == 0 {
		return nil, "gatekeeper_unreachable"
	}
	config := `url = "http://127.0.0.1:9099/` + path + "\"\n"
	if payload == nil {
		config += "request = \"GET\"\nheader = \"Expect:\"\n"
	} else {
		raw, err := json.Marshal(payload)
		if err != nil {
			return nil, "gatekeeper_refused"
		}
		quoted, _ := json.Marshal(string(raw))
		config += "request = \"POST\"\nheader = \"Expect:\"\nheader = \"Content-Type: application/json\"\ndata-raw = " + string(quoted) + "\n"
	}
	out, _, err := h.run(append([]string{"exec", "--interactive", "--user", "1000:1000", h.Gate}, args...), config)
	if err != nil {
		return nil, "gatekeeper_unreachable"
	}
	headers, body, ok := strings.Cut(out, "\r\n\r\n")
	if !ok || len(headers) > 65536 || strings.Count(headers, "\r\n") > 200 || len(body) > 65536 {
		return nil, "gatekeeper_answer_unreadable"
	}
	if !strings.HasPrefix(headers, "HTTP/1.1 200 ") {
		return nil, "gatekeeper_refused"
	}
	if payload != nil {
		var ack struct{ OK bool }
		if json.Unmarshal([]byte(body), &ack) != nil || !ack.OK {
			return nil, "gatekeeper_answer_unreadable"
		}
	}
	return []byte(body), ""
}

func (h *placeHandle) describePolicy(live bool) map[string]any {
	grants, missing := []map[string]string{}, []string{}
	for _, w := range h.Windows {
		grants = append(grants, w.describe())
	}
	var access any
	if live && h.State == "running" && len(grants) > 0 {
		access = "unknown"
		body, code := h.control("policy", nil)
		var policy struct {
			Mode            string
			Domains, Grants []string
		}
		if code == "" && json.Unmarshal(body, &policy) == nil && policy.Mode == "allowlist" && policy.Domains != nil && policy.Grants != nil {
			access = "granted"
			for _, w := range h.Windows {
				if !slices.Contains(policy.Grants, w.ID) {
					access = "needs_access"
					missing = append(missing, w.ID)
				}
			}
		}
	}
	return map[string]any{"network": h.network(), "grants": grants, "access": access, "needsAccess": missing}
}

func (h *placeHandle) policyAction(c placeCall) (any, error) {
	if !h.validPolicy() {
		return nil, placeDenied
	}
	switch c.Op {
	case "readPolicy":
		return h.describePolicy(c.Reply == "live"), nil
	case "restorePolicy":
		if h.State != "pending" {
			return nil, placeDenied
		}
		if c.Index == 0 {
			if len(h.Domains) == 0 {
				return true, nil
			}
			_, code := h.control("network", h.network())
			return code == "", nil
		}
		if c.Index > uint64(len(h.Windows)) {
			return nil, placeDenied
		}
		_, code := h.control("grants", h.Windows[c.Index-1])
		return code == "", nil
	}
	if h.State != "running" || h.Start == "" || h.ID == "" {
		return nil, placeDenied
	}
	next := h.placeBinding
	reply := map[string]any{}
	var path string
	var payload any
	switch c.Op {
	case "allowDomain":
		domain := strings.ToLower(strings.TrimSpace(c.Reply))
		if len(domain) > 253 || !placeDomain.MatchString(domain) {
			return map[string]string{"code": "invalid_domain", "message": "A domain is a name such as registry.npmjs.org: letters, digits and hyphens, with a dot."}, nil
		}
		if slices.Contains(h.Domains, domain) {
			return map[string]any{"network": h.network()}, nil
		}
		if len(h.Domains) >= 200 {
			return map[string]string{"code": "too_many_domains", "message": "This space already has as many opened domains as a list holds."}, nil
		}
		next.Domains = append(slices.Clone(h.Domains), domain)
		path, payload = "network", next.network()
		reply["network"] = payload
	case "windowGrant":
		if !validPlaceUpstream(c.Reply) {
			return map[string]string{"code": "invalid_grant_request", "message": "Expected an HTTP or HTTPS upstream without credentials, query or fragment."}, nil
		}
		var b [6]byte
		if _, err := rand.Read(b[:]); err != nil {
			return nil, err
		}
		w := placeWindow{"open-" + hex.EncodeToString(b[:]), c.Reply}
		next.Windows = append(slices.Clone(h.Windows), w)
		path, payload = "grants", w
		reply["grant"] = w.describe()
	default:
		return nil, placeDenied
	}
	data, err := json.Marshal(next)
	// Reserve space for the longer lifecycle state "deleting".
	if !next.validPolicy() || err != nil || len(data) > placeRecordLimit-16 {
		return nil, placeDenied
	}
	if _, code := h.control(path, payload); code != "" {
		return map[string]string{"code": code, "message": "The network filter did not confirm the change."}, nil
	}
	h.placeBinding = next
	if h.save(h.State) != nil {
		return map[string]string{"code": "space_record_unreadable", "message": "The network filter accepted the change, but the host could not confirm the saved record."}, nil
	}
	return reply, nil
}
