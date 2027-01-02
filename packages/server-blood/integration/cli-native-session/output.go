package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"runtime"
	"sort"
	"strings"
	"time"
)

func text(o object, k string) string  { v, _ := o[k].(string); return v }
func child(o object, k string) object { v, _ := o[k].(object); return v }
func millis(o object, k string) int64 {
	v, _ := o[k].(json.Number)
	n, _ := v.Float64()
	return int64(n)
}

func (c *command) rows(o object, k string) []object {
	items, ok := o[k].([]any)
	if !ok {
		c.fail(1, "Invalid "+k+" response.")
	}
	out := make([]object, 0, len(items))
	for _, item := range items {
		row, ok := item.(object)
		if !ok {
			c.fail(1, "Invalid "+k+" entry.")
		}
		out = append(out, row)
	}
	return out
}

func first(values ...string) string {
	for _, s := range values {
		if v := strings.TrimSpace(s); v != "" {
			return v
		}
	}
	return ""
}

func line(r object) string {
	title := first(text(r, "title"), text(r, "slug"), text(r, "id"), "untitled")
	m := child(r, "model")
	provider := first(text(m, "providerID"), text(m, "providerId"))
	id := first(text(m, "id"), text(m, "modelID"), text(m, "modelId"))
	model := "unknown-model"
	if provider != "" && id != "" {
		model = provider + "/" + id
	}
	s := fmt.Sprintf("- `%s` — `%s`, `%s`", title, model, first(text(r, "agent"), "unknown-agent"))
	if v := first(text(m, "variant")); v != "" && v != "default" {
		s += ", `" + v + "`"
	}
	if status := first(text(child(r, "status"), "type")); status != "" {
		s += " — status:" + status
	}
	return s + " — `" + first(text(r, "directory"), "unknown-directory") + "`"
}

func message(m object) string {
	label := "Assistant"
	if text(m, "role") == "user" {
		label = "User"
	}
	details := text(m, "model")
	if t := millis(m, "createdAt"); t != 0 {
		if details != "" {
			details = " " + details
		}
		details = time.UnixMilli(t).UTC().Format("2006-01-02T15:04:05.000Z") + details
	}
	if details != "" {
		details = "\n\n*" + details + "*"
	}
	return "**" + label + "**" + details + "\n\n" + text(m, "text")
}

type frame struct {
	start, guide, end, success, info, warning, failure string
}

func useColor(tty bool) bool {
	if force, ok := os.LookupEnv("FORCE_COLOR"); ok {
		return force != "0" && force != "false"
	}
	return tty && os.Getenv("TERM") != "dumb" && os.Getenv("NO_COLOR") == "" && os.Getenv("NODE_DISABLE_COLORS") == ""
}

// Old Windows consoles miss some of these signs, and only the terminals below are known to have them.
func drawsUnicode(system string, env func(string) string) bool {
	term, program := env("TERM"), env("TERM_PROGRAM")
	if system != "windows" {
		return term != "linux"
	}
	return env("CI") != "" || env("WT_SESSION") != "" || env("TERMINUS_SUBLIME") != "" || env("ConEmuTask") == "{cmd::Cmder}" ||
		program == "Terminus-Sublime" || program == "vscode" || term == "xterm-256color" || term == "alacritty" ||
		env("TERMINAL_EMULATOR") == "JetBrains-JediTerm"
}

func newFrame() frame {
	unicode := drawsUnicode(runtime.GOOS, os.Getenv)
	color := useColor(stdoutTTY())
	symbol := func(glyph, console, code string) string {
		if !unicode {
			glyph = console
		}
		if color {
			return "\033[" + code + "m" + glyph + "\033[39m"
		}
		return glyph
	}
	return frame{
		start: symbol("┌", "T", "90"), guide: symbol("│", "|", "90"), end: symbol("└", "—", "90"),
		success: symbol("◆", "*", "32"), info: symbol("●", "•", "34"),
		warning: symbol("▲", "!", "33"), failure: symbol("■", "x", "31"),
	}
}

func (f frame) log(marker, value string) {
	fmt.Println(f.guide)
	for _, line := range strings.Split(value, "\n") {
		if line == "" {
			fmt.Println(marker)
		} else {
			fmt.Println(marker + "  " + line)
		}
		marker = f.guide
	}
}

func (f frame) close(label string) {
	fmt.Printf("%s\n%s  %s\n\n", f.guide, f.end, label)
}

func printFailure(message string) {
	if !stdoutTTY() {
		if useColor(false) {
			fmt.Fprintf(os.Stderr, "\033[0m\033[31mError: %s\033[0m\n", message)
		} else {
			fmt.Fprintln(os.Stderr, "Error:", message)
		}
		return
	}
	f := newFrame()
	title := "Error"
	if os.Getenv("NO_COLOR") != "1" {
		title = "\033[1mError\033[22m"
	}
	fmt.Println(f.start + "  " + title)
	f.log(f.failure, message)
	f.close("failed")
}

func (c *command) receipt(r object, status string) {
	f := newFrame()
	title, end, prefix := "Session Prompt Sent", "sent", ""
	if c.action == "create" {
		title, end, prefix = "Session Created", "created", "initial "
	} else if c.action == "fork" {
		title, end = "Session Forked", "forked"
	}
	fmt.Println(f.start + "  " + title)
	f.log(f.success, c.id+"\ndirectory: "+c.directory)
	if w := child(r, "worktree"); c.action == "create" && text(w, "path") != "" {
		f.log(f.info, "worktree: "+first(text(w, "branch"), text(w, "name"), "created")+"\n"+text(w, "path"))
	}
	if r["promptDispatched"] == true {
		kind := "prompt"
		if r["dispatchedAsCommand"] == true {
			kind = "command"
		}
		f.log(f.info, prefix+kind+" dispatched")
	}
	if r["goalEnabled"] == true {
		label := "goal mode active"
		if budget, ok := r["goalTokenBudget"].(json.Number); ok && budget != "0" {
			label += "\nbudget: " + budget.String()
		}
		f.log(f.info, label)
	}
	if status != "" {
		f.log(f.info, "session status: "+status)
	}
	f.close(end)
}

func marshalPlain(v any) ([]byte, error) {
	var b bytes.Buffer
	enc := json.NewEncoder(&b)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(v); err != nil {
		return nil, err
	}
	return bytes.TrimSuffix(b.Bytes(), []byte("\n")), nil
}

// The old command prints status before every other key and keeps null values.
func statusFirstJSON(r object) ([]byte, error) {
	status := "ok"
	if value, ok := r["status"].(string); ok && (value == "ok" || value == "warning" || value == "error") {
		status = value
	}
	keys := make([]string, 0, len(r))
	for key := range r {
		if key != "status" {
			keys = append(keys, key)
		}
	}
	sort.Strings(keys)
	var compact bytes.Buffer
	statusRaw, err := marshalPlain(status)
	if err != nil {
		return nil, err
	}
	compact.WriteString(`{"status":`)
	compact.Write(statusRaw)
	for _, key := range keys {
		keyRaw, err := marshalPlain(key)
		if err != nil {
			return nil, err
		}
		valueRaw, err := marshalPlain(r[key])
		if err != nil {
			return nil, err
		}
		compact.WriteByte(',')
		compact.Write(keyRaw)
		compact.WriteByte(':')
		compact.Write(valueRaw)
	}
	compact.WriteByte('}')
	var out bytes.Buffer
	if err := json.Indent(&out, compact.Bytes(), "", "  "); err != nil {
		return nil, err
	}
	out.WriteByte('\n')
	return out.Bytes(), nil
}

type versionOutput struct {
	Status  string `json:"status"`
	Version string `json:"version"`
}

func versionResponse(version string) versionOutput { return versionOutput{"ok", version} }

func (c *command) print(r object) {
	if c.json {
		raw, err := statusFirstJSON(r)
		if err != nil {
			os.Exit(1)
		}
		if _, err := os.Stdout.Write(raw); err != nil {
			os.Exit(1)
		}
		return
	}
	status := text(child(r, "sessionStatus"), "type")
	switch c.action {
	case "list":
		rows := c.rows(r, "sessions")
		if len(rows) == 0 {
			fmt.Println("No sessions found.")
		}
		for _, row := range rows {
			fmt.Println(line(row))
		}
	case "messages":
		rows := c.rows(r, "messages")
		if len(rows) == 0 {
			fmt.Println("No text messages found.")
		}
		for i, row := range rows {
			if i > 0 {
				if c.quiet {
					fmt.Println()
				} else {
					fmt.Print("\n---\n\n")
				}
			}
			if c.quiet {
				fmt.Println(text(row, "text"))
			} else {
				fmt.Println(message(row))
			}
		}
	case "status":
		if c.quiet {
			fmt.Println(status)
		} else {
			fmt.Printf("%s status:%s directory:%s\n", c.id, status, c.directory)
		}
	default:
		last := child(r, "lastAssistantMessage")
		if c.quiet {
			fmt.Println(c.id)
			if t := text(last, "text"); t != "" {
				fmt.Println(t)
			}
			return
		}
		c.receipt(r, status)
		if last != nil {
			fmt.Println("\n" + message(last))
		}
	}
}
