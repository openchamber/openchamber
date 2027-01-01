package main

import (
	"os"
	"syscall"
	"time"
)

// Where the accounts meet the rest of the server. Blood owns client tokens,
// streams and the relay, so these leave as calls in the same queue as events.
func (r *acctRuntime) tell(kind string, fields map[string]any) {
	fields["call"] = kind
	r.events = append(r.events, string(acctJSON(fields)))
	select {
	case r.woken <- struct{}{}:
	default:
	}
}

func (r *acctRuntime) access(kind, account string, live []string, epoch float64) {
	if kind == "gone" && account == r.holder {
		r.holder = ""
	}
	if kind == "gone" && r.lease() == nil {
		relayNeeded(time.Time{})
	}
	if live == nil {
		live = []string{}
	}
	r.tell("access", map[string]any{"kind": kind, "account": account, "live": live, "epoch": epoch})
}

func (r *acctRuntime) signedOut(row acctRow) {
	if stat, err := os.Lstat(r.dir); err == nil {
		st, _ := stat.Sys().(*syscall.Stat_t)
		browserForget(&loginOwner{files: loginFiles{path: r.dir, dev: uint64(st.Dev), ino: st.Ino}}, row.Account)
	}
	r.tell("signed-out", map[string]any{"account": row.Account})
	r.spawn("account-keys", func() {
		if f := acctTry(func() { r.forgetKeys(row.Account, row.Device) }); f != nil {
			acctWarn("account-keys", "could not remove the account's keys: "+f.msg)
		}
	})
}

func (r *acctRuntime) keysChanged(account, inc string) {
	if r.stopped {
		return
	}
	r.beat()
	r.syncKeys(account, inc)
}

func (r *acctRuntime) membersChanged(account string, pin loginPin, live []string) {
	known := map[string]bool{}
	for _, device := range live {
		known[device] = true
	}
	browserMu.Lock()
	h := &browserHost
	if h.verdicts == nil {
		h.verdicts, h.checks, h.settled = map[string]browserVerdict{}, map[string]bool{}, map[string]browserSettled{}
	}
	// A shorter list is the one of a new storage, which these keys already trust.
	if pin.Seq < h.settled[account].seq {
		delete(h.settled, account)
	}
	browserSettle(account, pin.Seq, pin.Digest, known)
	browserMu.Unlock()
	r.tell("members", map[string]any{"account": account, "live": live})
}

func (r *acctRuntime) notice(kind string) { r.tell(kind, map[string]any{}) }
func (r *acctRuntime) pageNotice(account string, message map[string]any) {
	r.tell("page", map[string]any{"account": account, "message": message})
}

func (r *acctRuntime) openDir() *os.File {
	dir, err := os.Open(r.dir)
	if err != nil {
		return nil
	}
	return dir
}
