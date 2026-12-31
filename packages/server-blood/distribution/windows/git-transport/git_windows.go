package main

import "ocplace/plat"

func init() {
	system, install := machineRoots(true)
	if tools, ok := windowsPrograms(system, install, true); ok {
		plat.Git = tools.git
	}
}
