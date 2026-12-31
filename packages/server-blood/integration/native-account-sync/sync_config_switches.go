package main

import (
	"bytes"
	"encoding/json"
	"os"
	"slices"
	"strings"
	"unicode/utf8"
)

// The plugins switched off in the profile, in the format web and
// server/plugin_switches.blood share. Only names that mean the same on another
// machine leave it. A path to a local plugin file stays in the list.
const configSwitchFile = "plugin-switches.json"
const configSwitchKey = "switches"

type configSwitches struct {
	raw   []byte
	meta  syncMap
	names []string
	// The user switched a portable plugin on again, so none is off by choice.
	chosen bool
}

func configSwitchName(name string) bool {
	ref, ok := strings.CutPrefix(name, "plugin:")
	return ok && configPortableRef(ref)
}

// A damaged list is an error. Read as empty it would switch every plugin on,
// here and on every other device.
func configSwitchRead(profile *os.File) (*configSwitches, error) {
	raw, mode, err := configReadFile(profile, configSwitchFile, 0)
	if err != nil {
		return nil, err
	}
	list := &configSwitches{raw: raw, meta: syncMap{}}
	if raw == nil {
		return list, nil
	}
	if mode&0111 != 0 {
		list.meta["executable"] = true
	}
	var doc syncMap
	if !utf8.Valid(raw) || json.Unmarshal(raw, &doc) != nil {
		return nil, accountUnavailable
	}
	rows, ok := doc["disabled"].([]any)
	if !ok {
		return nil, accountUnavailable
	}
	for _, row := range rows {
		name, ok := row.(string)
		// The decoder replaces half of a surrogate pair. Writing that back
		// would rename a local path.
		if !ok || !strings.HasPrefix(name, "plugin:") || name == "plugin:" ||
			strings.ContainsRune(name, utf8.RuneError) && !bytes.ContainsRune(raw, utf8.RuneError) {
			return nil, accountUnavailable
		}
		if !slices.Contains(list.names, name) {
			list.names = append(list.names, name)
		}
	}
	list.chosen = doc["syncSet"] == true
	return list, nil
}

func (l *configSwitches) split() (portable, local []string) {
	portable, local = []string{}, []string{}
	for _, name := range l.names {
		if configSwitchName(name) {
			portable = append(portable, name)
		} else {
			local = append(local, name)
		}
	}
	return
}

func configSwitchItem(names []string) *syncItem {
	slices.Sort(names)
	return &syncItem{syncJSON(syncMap{"disabled": names}), "application/json", syncMap{}}
}

// Nil until this profile has made a choice about a portable plugin.
func (l *configSwitches) item() *syncItem {
	names, _ := l.split()
	if len(names) == 0 && !l.chosen {
		return nil
	}
	return configSwitchItem(names)
}

func configSwitchParse(item *syncItem) ([]string, bool) {
	if item == nil || item.ContentType != "application/json" || item.Meta == nil || len(item.Meta) != 0 {
		return nil, false
	}
	var doc struct {
		Disabled []string `json:"disabled"`
	}
	if json.Unmarshal(item.Body, &doc) != nil || doc.Disabled == nil ||
		!bytes.Equal(item.Body, syncJSON(syncMap{"disabled": doc.Disabled})) {
		return nil, false
	}
	for i, name := range doc.Disabled {
		if !configSwitchName(name) || i > 0 && name <= doc.Disabled[i-1] {
			return nil, false
		}
	}
	return doc.Disabled, true
}

func (c *configSync) saveSwitches(next *syncItem) error {
	names, ok := configSwitchParse(next)
	if next != nil && !ok {
		return os.ErrInvalid
	}
	_, local := c.switches.split()
	doc := struct {
		Version  int      `json:"version"`
		Disabled []string `json:"disabled"`
		SyncSet  bool     `json:"syncSet,omitempty"`
	}{1, append(local, names...), next != nil && len(names) == 0}
	slices.Sort(doc.Disabled)
	var out bytes.Buffer
	e := json.NewEncoder(&out)
	e.SetEscapeHTML(false)
	e.SetIndent("", "  ")
	if err := e.Encode(doc); err != nil {
		return err
	}
	var old *syncItem
	if c.switches.raw != nil {
		old = &syncItem{c.switches.raw, syncFileType, c.switches.meta}
	}
	return c.store(c.p.t.profile, configSwitchFile, old, &syncItem{out.Bytes(), syncFileType, c.switches.meta})
}

// Both devices changed the list. As in web, a name removed on either side is
// gone and a name added on either side stays.
func configSwitchMerge(base, local, remote *syncItem) ([]byte, bool) {
	before, ok := configSwitchParse(base)
	mine, a := configSwitchParse(local)
	theirs, b := configSwitchParse(remote)
	if base != nil && !ok || !a || !b {
		return nil, false
	}
	names := []string{}
	for _, name := range append(slices.Clone(mine), theirs...) {
		dropped := slices.Contains(before, name) && !(slices.Contains(mine, name) && slices.Contains(theirs, name))
		if !dropped && !slices.Contains(names, name) {
			names = append(names, name)
		}
	}
	return configSwitchItem(names).Body, true
}
