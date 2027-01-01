package main

import "ocplace/plat"

func init() {
	if git := installedGit(); git != "" {
		plat.Git = git
	}
}
