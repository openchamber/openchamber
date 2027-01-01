package main

import (
	"fmt"
	"net"
	"os"
	"strings"
)

func resolveHostValue(hostFlag, hostnameFlag string, lan bool, envHost string) string {
	if hostFlag != "" {
		return hostFlag
	}
	if lan {
		return "0.0.0.0"
	}
	if hostnameFlag != "" {
		return hostnameFlag
	}
	if value := strings.TrimSpace(envHost); value != "" {
		return value
	}
	return "127.0.0.1"
}

func isLoopbackHost(host string) bool {
	value := strings.ToLower(strings.TrimSpace(host))
	if strings.HasPrefix(value, "[") && strings.HasSuffix(value, "]") {
		value = value[1 : len(value)-1]
	}
	if strings.HasPrefix(value, "::ffff:") {
		mapped := value[len("::ffff:"):]
		if ip := net.ParseIP(mapped); ip != nil && ip.To4() != nil {
			value = mapped
		}
	}
	if value == "localhost" {
		return true
	}
	if ip := net.ParseIP(value); ip != nil {
		if v4 := ip.To4(); v4 != nil {
			return v4[0] == 127
		}
		return value == "::1"
	}
	parts := strings.Split(value, ".")
	if len(parts) != 4 {
		return false
	}
	first := true
	for i, part := range parts {
		if part == "" {
			return false
		}
		n := 0
		for _, c := range part {
			if c < '0' || c > '9' {
				return false
			}
			n = n*10 + int(c-'0')
		}
		if n > 255 {
			return false
		}
		if i == 0 {
			first = n == 127
		}
	}
	return first
}

func unauthLanError(host string) string {
	return fmt.Sprintf("OpenChamber refuses to bind to %s without UI authentication. Set --ui-password or OPENCHAMBER_UI_PASSWORD before exposing it over LAN, or set OPENCHAMBER_ALLOW_UNAUTHENTICATED_LAN=true to accept the risk.", host)
}

func levenshtein(a, b string) int {
	ar, br := []rune(a), []rune(b)
	prev := make([]int, len(br)+1)
	cur := make([]int, len(br)+1)
	for j := range prev {
		prev[j] = j
	}
	for i := 1; i <= len(ar); i++ {
		cur[0] = i
		for j := 1; j <= len(br); j++ {
			cost := 1
			if ar[i-1] == br[j-1] {
				cost = 0
			}
			cur[j] = min(prev[j]+1, min(cur[j-1]+1, prev[j-1]+cost))
		}
		prev, cur = cur, prev
	}
	return prev[len(br)]
}

func closestCommand(name string) string {
	known := []string{"serve", "stop", "restart", "status", "schedule", "session", "models", "projects", "control", "tunnel", "startup", "logs", "update"}
	best, distance := "", 4
	lower := strings.ToLower(name)
	for _, candidate := range known {
		d := levenshtein(lower, strings.ToLower(candidate))
		if d < distance {
			best, distance = candidate, d
		}
	}
	if distance <= 3 {
		return best
	}
	return ""
}

func unsafeBrowserPort(port int) bool {
	switch port {
	case 1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53, 69, 77, 79, 87, 95, 101, 102, 103, 104,
		109, 110, 111, 113, 115, 117, 119, 123, 135, 137, 139, 143, 161, 179, 389, 427, 465, 512, 513, 514, 515,
		526, 530, 531, 532, 540, 548, 554, 556, 563, 587, 601, 636, 989, 990, 993, 995, 1719, 1720, 1723,
		2049, 3659, 4045, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669, 6697, 10080:
		return true
	}
	return false
}

func apiHost(host string) string {
	value := strings.TrimSpace(host)
	if value == "" || value == "0.0.0.0" {
		return "127.0.0.1"
	}
	if value == "::" || value == "[::]" {
		return "[::1]"
	}
	if strings.HasPrefix(value, "[") && strings.HasSuffix(value, "]") {
		return value
	}
	if ip := net.ParseIP(value); ip != nil && strings.Contains(value, ":") {
		return "[" + value + "]"
	}
	return value
}

func headlessEnv() bool {
	value := strings.TrimSpace(strings.ToLower(os.Getenv("OPENCHAMBER_API_ONLY")))
	return value == "true" || value == "1"
}
