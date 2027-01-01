package main

import "os"

// pcPlanFile compares the opened file with the one it looked at.
const pcNoFollow = 0

func pcAlive(pid int) bool {
	p, err := os.FindProcess(pid)
	if err != nil {
		return false
	}
	p.Release()
	return true
}
