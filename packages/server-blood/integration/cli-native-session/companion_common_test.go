package main

import (
	"reflect"
	"testing"
)

func TestPlainForm(t *testing.T) {
	cases := []struct {
		args []string
		want bool
	}{
		{nil, true},
		{[]string{"serve"}, true},
		{[]string{"start"}, true},
		{[]string{"status"}, true},
		{[]string{"--json", "serve"}, true},
		{[]string{"serve", "--json"}, true},
		{[]string{"--port", "3000"}, true},
		{[]string{"--port", "65535", "serve"}, true},
		{[]string{"--port=65535", "serve"}, true},
		{[]string{"-p", "3000", "logs"}, true},
		{[]string{"serve", "--host=127.0.0.1"}, true},
		{[]string{"serve", "--host", "localhost"}, true},
		{[]string{"--host", "serve"}, true},
		{[]string{"serve", "--lan"}, true},
		{[]string{"serve", "--api-only"}, true},
		{[]string{"serve", "--foreground"}, true},
		{[]string{"serve", "--no-daemon"}, true},
		{[]string{"serve", "--daemon"}, true},
		{[]string{"serve", "-d"}, true},
		{[]string{"serve", "--plain"}, true},
		{[]string{"serve", "--quiet"}, true},
		{[]string{"serve", "-q"}, true},
		{[]string{"serve", "--ui-password=secret"}, true},
		{[]string{"logs"}, true},
		{[]string{"logs", "--all"}, true},
		{[]string{"logs", "--no-follow"}, true},
		{[]string{"logs", "--lines=10"}, true},
		{[]string{"logs", "--lines", "10"}, true},
		{[]string{"--all", "logs"}, true},
		{[]string{"--lines", "10", "logs"}, true},
		{[]string{"serve", "--ui-password="}, false},
		{[]string{"serve", "--ui-password=", "--api-only"}, false},
		{[]string{"serve", "--host="}, false},
		{[]string{"serve", "--lines=10"}, false},
		{[]string{"serve", "--lines"}, false},
		{[]string{"logs", "--lines=0"}, false},
		{[]string{"logs", "--lines=abc"}, false},
		{[]string{"logs", "--lines"}, false},
		{[]string{"serve", "--port=0"}, false},
		{[]string{"serve", "--port=65536"}, false},
		{[]string{"serve", "--port"}, false},
		{[]string{"serve", "--port", "0"}, false},
		{[]string{"serve", "--host", "-x"}, false},
		{[]string{"serve", "--json", "--foreground"}, false},
		{[]string{"--json", "--foreground", "serve"}, false},
		{[]string{"session"}, false},
		{[]string{"--json", "session", "list"}, false},
		{[]string{"schedule"}, false},
		{[]string{"models"}, false},
		{[]string{"projects"}, false},
		{[]string{"tunnel"}, false},
		{[]string{"help"}, false},
		{[]string{"serve", "extra"}, false},
		{[]string{"serve", "--"}, false},
		{[]string{"--unknown"}, false},
		{[]string{"serve", "--quiet=1"}, false},
		{[]string{"logs", "--all", "--lines=10"}, true},
	}
	for _, tc := range cases {
		if got := plainForm(tc.args); got != tc.want {
			t.Errorf("plainForm(%q) = %v, want %v", tc.args, got, tc.want)
		}
	}
}

func TestCompanionDirectFirstWord(t *testing.T) {
	cases := []struct {
		args []string
		want bool
	}{
		{nil, false},
		{[]string{"serve"}, false},
		{[]string{"session", "list"}, true},
		{[]string{"schedule", "status"}, true},
		{[]string{"models"}, true},
		{[]string{"projects"}, true},
		{[]string{"tunnel", "help"}, true},
		{[]string{"--json", "session", "list"}, false},
		{[]string{"--json", "serve", "--ui-password="}, false},
		{[]string{"serve", "--ui-password="}, false},
		{[]string{"--", "session"}, false},
	}
	for _, tc := range cases {
		if got := companionDirect(tc.args); got != tc.want {
			t.Errorf("companionDirect(%q) = %v, want %v", tc.args, got, tc.want)
		}
	}
}

func TestSplitZeroList(t *testing.T) {
	cases := []struct {
		raw  []byte
		want []string
	}{
		{nil, nil},
		{[]byte{}, nil},
		{[]byte("serve\x00"), []string{"serve"}},
		{[]byte("serve\x00--json\x00--port=3000\x00"), []string{"serve", "--json", "--port=3000"}},
		{[]byte("a\x00\x00b\x00"), []string{"a", "", "b"}},
		{[]byte("\x00"), []string{""}},
		{[]byte("a\x00trailing"), []string{"a"}},
		{[]byte("no terminator"), nil},
		{[]byte("--ui-password=secret\x00serve\x00"), []string{"--ui-password=secret", "serve"}},
	}
	for _, tc := range cases {
		got := splitZeroList(tc.raw)
		if !reflect.DeepEqual(got, tc.want) {
			t.Errorf("splitZeroList(%q) = %q, want %q", tc.raw, got, tc.want)
		}
	}
}

func TestFormatLaunchSettings(t *testing.T) {
	keys := []string{"OPENCODE_HOST", "OPENCODE_SKIP_START", "OPENCODE_PORT"}
	cases := []struct {
		name string
		s    keptLaunch
		want []string
	}{
		{
			name: "absent settings and no password",
			s: keptLaunch{
				IncludeValues: true,
				Values:        map[string]string{"OPENCODE_HOST": "http://127.0.0.1:4096", "OPENCODE_PORT": ""},
				Directory:     `C:\work`,
			},
			want: []string{
				"OPENCODE_HOST=http://127.0.0.1:4096",
				"-OPENCODE_SKIP_START",
				"OPENCODE_PORT=",
				"-OPENCHAMBER_UI_PASSWORD_FILE",
				`OPENCHAMBER_LOCAL_DIRECTORY=C:\work`,
			},
		},
		{
			name: "known password and api only",
			s: keptLaunch{
				IncludeValues: true,
				Values:        map[string]string{},
				Password:      "secret",
				HasPassword:   true,
				Directory:     "/srv/app",
				ApiOnly:       true,
			},
			want: []string{
				"-OPENCODE_HOST",
				"-OPENCODE_SKIP_START",
				"-OPENCODE_PORT",
				"-OPENCHAMBER_UI_PASSWORD_FILE",
				"OPENCHAMBER_UI_PASSWORD=secret",
				"OPENCHAMBER_LOCAL_DIRECTORY=/srv/app",
				"api-only",
			},
		},
		{
			name: "password file ignores known password",
			s: keptLaunch{
				IncludeValues: true,
				Values:        map[string]string{},
				PasswordFile:  "/run/secrets/ui",
				Password:      "ignored",
				HasPassword:   true,
				Directory:     "/srv/app",
			},
			want: []string{
				"-OPENCODE_HOST",
				"-OPENCODE_SKIP_START",
				"-OPENCODE_PORT",
				"-OPENCHAMBER_UI_PASSWORD",
				"OPENCHAMBER_UI_PASSWORD_FILE=/run/secrets/ui",
				"OPENCHAMBER_LOCAL_DIRECTORY=/srv/app",
			},
		},
		{
			name: "legacy without launch env",
			s: keptLaunch{
				IncludeValues: false,
				Password:      "legacy",
				HasPassword:   true,
				Directory:     "",
			},
			want: []string{
				"-OPENCHAMBER_UI_PASSWORD_FILE",
				"OPENCHAMBER_UI_PASSWORD=legacy",
			},
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			raw := formatLaunchSettings(keys, tc.s)
			if len(raw) == 0 || raw[len(raw)-1] != 0 {
				t.Fatalf("output not zero terminated: %q", raw)
			}
			got := splitZeroList(raw)
			if !reflect.DeepEqual(got, tc.want) {
				t.Fatalf("got %q, want %q", got, tc.want)
			}
			zeros := 0
			for _, b := range raw {
				if b == 0 {
					zeros++
				}
			}
			if zeros != len(tc.want) {
				t.Fatalf("got %d zero terminators, want %d", zeros, len(tc.want))
			}
		})
	}
}
