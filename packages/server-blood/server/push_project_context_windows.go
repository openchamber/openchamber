package main

import (
	"strings"

	"ocplace/plat"
)

func pcWithin(profile, path string) bool {
	base := strings.ToUpper(profile)
	return strings.EqualFold(path, profile) || strings.HasPrefix(strings.ToUpper(path), base+"/")
}

func pcShared(fd int, directory bool) bool { return plat.Shared(fd, directory) }

// os.Root supports removing a single hard link on filesystems without
// FileDispositionInfoEx. plat.Root verifies the reopened directory ID.
func pcUnlink(fd int, name string) error {
	root, err := plat.Root(fd)
	if err != nil {
		return err
	}
	defer root.Close()
	return root.Remove(name)
}
