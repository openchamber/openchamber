package main

import (
	"context"
	"errors"
	"net"
	"net/http"
	"strconv"
	"strings"
	"time"
)

type owner struct {
	Port, PID int
	Address   string
	Identity  string
	Protected bool
	// Set on Windows only: where the server was told to listen, and how it was started.
	Host, LaunchMode string `json:",omitempty"`
}

// Requests name 127.0.0.1. The connection goes where the server really listens.
func (o owner) address() string {
	if o.Address == "" {
		return "127.0.0.1"
	}
	return o.Address
}

var changed = errors.New("local server owner changed or unavailable")

func (o owner) current(ctx context.Context) bool {
	live, err := owners(ctx, o.Port)
	return err == nil && len(live) == 1 && live[0] == o
}

func (o owner) dial(ctx context.Context, network, addr string) (net.Conn, error) {
	if addr != "127.0.0.1:"+strconv.Itoa(o.Port) || !o.current(ctx) {
		return nil, changed
	}
	conn, err := (&net.Dialer{}).DialContext(ctx, "tcp", net.JoinHostPort(o.address(), strconv.Itoa(o.Port)))
	if err != nil {
		return nil, err
	}
	// TCP connect can complete before the server calls accept.
	ctx, cancel := context.WithTimeout(ctx, time.Second)
	defer cancel()
	for ctx.Err() == nil {
		if o.accepted(ctx, conn.LocalAddr().(*net.TCPAddr).Port) {
			if o.current(ctx) {
				return conn, nil
			}
			break
		}
		select {
		case <-ctx.Done():
		case <-time.After(10 * time.Millisecond):
		}
	}
	conn.Close()
	return nil, changed
}

func (o owner) client() *http.Client {
	return &http.Client{
		Transport:     &http.Transport{DisableKeepAlives: true, DisableCompression: true, DialContext: o.dial},
		CheckRedirect: local.CheckRedirect,
	}
}

func (o owner) ready() bool {
	ctx, cancel := context.WithTimeout(context.Background(), 1200*time.Millisecond)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "http://127.0.0.1:3000/health", nil)
	if err != nil {
		return false
	}
	req.Header.Set("Accept", "text/plain")
	resp, err := o.client().Do(req)
	if err != nil {
		return false
	}
	resp.Body.Close()
	return resp.StatusCode >= 200 && resp.StatusCode < 300
}

func (c *command) managedTarget() owner {
	live, err := owners(context.Background(), 0)
	if err != nil {
		c.fail(1, "Cannot verify local OpenChamber instances.")
	}
	switch len(live) {
	case 0:
		c.fail(1, "No running OpenChamber server found. Start one with `openchamber serve`, or pass --port <port>.")
	case 1:
		return live[0]
	}
	var ports []string
	for _, entry := range live {
		if entry.Port == 3000 && entry.ready() {
			return entry
		}
		ports = append(ports, strconv.Itoa(entry.Port))
	}
	c.fail(2, "Multiple OpenChamber instances are running (ports: "+strings.Join(ports, ", ")+"). Choose one with --port <port>.")
	return owner{}
}
