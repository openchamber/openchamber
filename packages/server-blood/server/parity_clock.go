package main

import (
	"encoding/binary"
	"os"
	"time"
)

// parityNow keeps Go time on the same shifted wall clock as the other
// programs of a parity stand. Production runs without PARITY_CLOCK.
func parityNow() time.Time {
	now := time.Now()
	path := os.Getenv("PARITY_CLOCK")
	if path == "" {
		return now
	}
	raw, err := os.ReadFile(path)
	if err != nil || len(raw) < 8 {
		return now
	}
	shift := int64(binary.LittleEndian.Uint64(raw[:8]))
	return now.Add(time.Duration(shift) * time.Millisecond)
}
