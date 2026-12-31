package main

import (
	"context"
	"crypto/ecdsa"
	"encoding/json"
	"encoding/json/jsontext"
	"io"
	"ocplace/plat"
	"strings"
	"sync"
	"time"
)

// The port comes from the bound Blood listener, never from a tunnel frame.
// Without this process's proof the listener could not tell a tunnelled
// request from a local one, so nothing is forwarded at all.
func (c *relayControl) configureTunnel(dir int, port, proof string) error {
	local, err := newRelayLocal(port, proof)
	if err != nil {
		return err
	}
	root, err := plat.Root(dir)
	if err != nil {
		return err
	}
	defer root.Close()
	obj, err := relayRead(root, pushIdentityFile)
	if err != nil {
		return err
	}
	signing, err := relayPair(obj["signingKey"])
	if err != nil || relayIdentity(signing) != c.id {
		return badPush
	}
	key, err := relayPair(obj["encryptionKey"])
	if err != nil {
		return err
	}
	c.local = local
	c.encryption, err = key.ECDH()
	return err
}

// Announced devices. Their channels outlive a lost control socket: the next
// one starts with a sync that ends those the relay no longer knows.
type relayClients struct {
	open   map[string]*relayClient
	active sync.WaitGroup
}

type relayClient struct {
	stop context.CancelFunc
	done chan struct{}
}

const maxRelayClients = 64

func (r *relayClients) close() {
	for _, client := range r.open {
		client.stop()
	}
	r.active.Wait()
}

func (r *relayClients) remove(id string) {
	if client := r.open[id]; client != nil {
		client.stop()
		delete(r.open, id)
	}
}

func (c *relayControl) announce(ctx context.Context, key *ecdsa.PrivateKey, version string, clients *relayClients, raw []byte) {
	var msg struct {
		Type, ConnectionID string
		ConnectionIDs      []string
	}
	if !jsontext.Value(raw).IsValid() || json.Unmarshal(raw, &msg) != nil {
		return
	}
	switch msg.Type {
	case "disconnected":
		clients.remove(msg.ConnectionID)
		return
	case "connected":
		msg.ConnectionIDs = []string{msg.ConnectionID}
	case "sync":
		wanted := make(map[string]bool)
		for _, id := range msg.ConnectionIDs {
			wanted[id] = true
		}
		for id := range clients.open {
			if !wanted[id] {
				clients.remove(id)
			}
		}
	default:
		return
	}
	for id, client := range clients.open {
		select {
		case <-client.done:
			delete(clients.open, id)
		default:
		}
	}
	for _, id := range msg.ConnectionIDs {
		if len(clients.open) >= maxRelayClients || clients.open[id] != nil || !relayConnection(id) {
			continue
		}
		child, cancel := context.WithCancel(ctx)
		client := &relayClient{cancel, make(chan struct{})}
		clients.open[id] = client
		clients.active.Go(func() {
			defer close(client.done)
			defer cancel()
			for delay := time.Second; child.Err() == nil; delay = min(delay*2, 8*time.Second) {
				if socket := c.upgrade(child, key, version, id); socket != nil {
					c.dataSession(child, socket, id)
					return
				}
				select {
				case <-child.Done():
				case <-time.After(delay):
				}
			}
		})
	}
}

// The id becomes a request header, and a dot would split the signed text.
func relayConnection(id string) bool {
	return len(id) > 0 && len(id) <= 128 && !strings.ContainsFunc(id, func(r rune) bool { return r <= ' ' || r > '~' || r == '.' })
}

// The channel owns the socket and closes it, at the latest with ctx.
func (c *relayControl) dataSession(parent context.Context, socket io.ReadWriteCloser, connection string) {
	ctx, cancel := context.WithCancel(parent)
	defer cancel()
	c.clients.Add(1)
	defer c.clients.Add(-1)
	if ch, err := newHostChannel(ctx, socket, c.encryption); err == nil {
		newHostTunnel(ctx, cancel, ch, c, connection).run()
	}
}
