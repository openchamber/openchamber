package main

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

const (
	relayHeadstart   = 1500 * time.Millisecond
	routePreference  = 150 * time.Millisecond
	routeProbeWait   = 5 * time.Second
	relayProbeWait   = 15 * time.Second
	routeEnrollWait  = 15 * time.Second
	secretNeedsHTTPS = "This address is not on your own network, so the hub sends a password or a pairing secret to it only over https"
)

// The ways to a machine, in the order of its record.
type machineChoice struct {
	Routes []bridgeRoute
	// The server each way must lead to. Empty accepts any, for a new machine.
	Expected []string
	// A new machine: the words differ, and this computer itself is refused.
	Enroll bool
	Relay  bool
}

type routeAnswer struct {
	Index   int    `json:"index"`
	Port    int    `json:"port,omitempty"`
	Pass    string `json:"pass,omitempty"`
	Server  string `json:"serverId,omitempty"`
	Version string `json:"version,omitempty"`
	Code    string `json:"code,omitempty"`
	Error   string `json:"error,omitempty"`
}

// Asks the direct ways at once. An earlier one that answers a moment later
// still wins, and the relay starts only when they are slow or have failed.
func machineChoose(in relayFrame) ([]byte, error) {
	var ask machineChoice
	if json.Unmarshal(in.Body, &ask) != nil || len(ask.Routes) > 64 {
		return nil, badPush
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	answers := make(chan routeAnswer, len(ask.Routes))
	try := func(i int) { go func() { answers <- askRoute(ctx, in, ask, i) }() }
	direct, relay := 0, -1
	pending := map[int]bool{}
	for i, route := range ask.Routes {
		if route.Kind == "relay" {
			if relay < 0 && ask.Relay {
				relay = i
			}
			continue
		}
		pending[i] = true
		direct++
		try(i)
	}
	failures := []routeAnswer{}
	var best *routeAnswer
	var head, preference <-chan time.Time
	relayRuns, relayFailed := false, false
	start := func() {
		if relay >= 0 && !relayRuns {
			relayRuns = true
			try(relay)
		}
	}
	if direct == 0 {
		start()
	} else if relay >= 0 {
		head = time.After(relayHeadstart)
	}
	for best != nil || len(pending) > 0 || relayRuns && !relayFailed {
		if best != nil {
			earlier := false
			for i := range pending {
				earlier = earlier || i < best.Index
			}
			if !earlier {
				break
			}
		}
		select {
		case <-head:
			head = nil
			start()
			continue
		case <-preference:
			clear(pending)
			continue
		case got := <-answers:
			if got.Index == relay {
				if got.Code != "" {
					relayFailed = true
					failures = append(failures, got)
					continue
				}
				best = &got
				clear(pending)
				continue
			}
			delete(pending, got.Index)
			if got.Code != "" {
				failures = append(failures, got)
			} else if best == nil || got.Index < best.Index {
				best = &got
				if preference == nil {
					preference = time.After(routePreference)
				}
			}
			if len(pending) == 0 && best == nil {
				start()
			}
		}
	}
	return json.Marshal(map[string]any{"winner": best, "failures": failures})
}

func askRoute(ctx context.Context, in relayFrame, ask machineChoice, i int) routeAnswer {
	route := ask.Routes[i]
	failed := func(code, text string) routeAnswer { return routeAnswer{Index: i, Code: code, Error: text} }
	server := ""
	if !ask.Enroll && len(ask.Expected) == 1 {
		server = ask.Expected[0]
	}
	wait := routeProbeWait
	if ask.Enroll {
		wait = routeEnrollWait
	} else if route.Kind == "relay" {
		wait = relayProbeWait
	}
	ctx, cancel := context.WithTimeout(ctx, wait)
	defer cancel()
	b, pass, err := bridgeFor(route, server, in.Content, in.Message, in.Key)
	if err == nil {
		var res *http.Response
		req, _ := http.NewRequestWithContext(ctx, "GET", "http://127.0.0.1:"+strconv.Itoa(b.port)+"/health", nil)
		req.Header.Set(bridgeHeader, pass)
		if res, err = chooseClient.Do(req); err == nil {
			defer res.Body.Close()
			var body []byte
			if body, err = io.ReadAll(io.LimitReader(res.Body, identityMax+1)); err == nil {
				return judgeRoute(in, ask, i, b.port, pass, res, body)
			}
		}
	}
	if ctx.Err() != nil {
		err = context.DeadlineExceeded
		if route.Kind == "relay" {
			return failed("node_unreachable", "The machine did not answer in time through the relay")
		}
	}
	known := machineKnown(err)
	return failed(known.Code, enrollWords(ask, i, known))
}

// A new machine gets a secret, so the words name that.
func enrollWords(ask machineChoice, i int, told machineError) string {
	route := ask.Routes[i]
	if !ask.Enroll || route.Kind != "direct" || !strings.HasPrefix(route.URL, "http:") {
		return told.Error
	}
	if told.Code == "https_required" {
		return secretNeedsHTTPS
	}
	if strings.HasPrefix(told.Error, "The machine could not be reached: getaddrinfo ") {
		if u, err := url.Parse(route.URL); err == nil {
			return u.Hostname() + " does not resolve"
		}
	}
	return told.Error
}

var chooseClient = &http.Client{Transport: &http.Transport{DisableCompression: true, IdleConnTimeout: bridgeIdle},
	CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

func judgeRoute(in relayFrame, ask machineChoice, i, port int, pass string, res *http.Response, body []byte) routeAnswer {
	failed := func(code, text string) routeAnswer { return routeAnswer{Index: i, Code: code, Error: text} }
	if res.StatusCode == bridgeFailed && res.Header.Get(bridgeHeader) != "" {
		var told machineError
		json.Unmarshal(body, &told)
		return failed(told.Code, enrollWords(ask, i, told))
	}
	var health struct {
		ServerID string
		Version  string `json:"openchamberVersion"`
	}
	read := res.StatusCode == 200 && len(body) <= identityMax && json.Unmarshal(body, &health) == nil
	if !ask.Enroll {
		if !read || health.ServerID == "" {
			return failed("node_unreachable", "No OpenChamber answered on this route")
		}
	} else if !read || health.ServerID == "" && health.Version == "" {
		return failed("not_openchamber", "No OpenChamber answered at this address")
	} else if health.ServerID == "" {
		return failed("needs_update", "This OpenChamber is too old to be added as a machine; update it first")
	}
	known := len(ask.Expected) == 0
	for _, id := range ask.Expected {
		known = known || id == health.ServerID
	}
	if !known {
		if ask.Enroll {
			return failed("server_mismatch", "A different OpenChamber answered at this address than the one the link was made on")
		}
		return failed("server_mismatch", "A different OpenChamber answers on this route now")
	}
	if ask.Enroll && health.ServerID == in.ServerID {
		return failed("own_server", "This is the computer you are on")
	}
	if ask.Enroll {
		// From here on the way belongs to this server alone.
		named, _, err := bridgeFor(ask.Routes[i], health.ServerID, in.Content, in.Message, "")
		if err != nil {
			known := machineKnown(err)
			return failed(known.Code, known.Error)
		}
		port = named.port
	}
	return routeAnswer{Index: i, Port: port, Pass: pass, Server: health.ServerID, Version: health.Version}
}
