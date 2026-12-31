package main

import (
	"crypto/sha256"
	"encoding/json"
	"errors"
	"math"
	"os/exec"
	"regexp"
	"strconv"
	"strings"
	"sync"
)

const resourceRetired = "node@sha256:dd5847a04b0deee391fa145f1f4c6d214196668b6bcc7988ebed67249f226844"

var resourceSize = regexp.MustCompile(`^(\d+(?:\.\d+)?)\s*(B|kB|KB|MB|GB|TB|PB)$`)
var resourceVolume = regexp.MustCompile(`^openchamber-space-([0-9a-f]{12})-volume-(work|home)$`)
var resourceInUse = regexp.MustCompile(`(?i)\bis in use\b|\bbeing used by\b|\bmust be forced\b|\bcontainer is running\b`)

func resourceBytes(text string) (uint64, error) {
	m := resourceSize.FindStringSubmatch(strings.TrimSpace(text))
	if m == nil {
		return 0, nil
	}
	n, e := strconv.ParseFloat(m[1], 64)
	n = math.Round(n * map[string]float64{"B": 1, "kB": 1e3, "KB": 1e3, "MB": 1e6, "GB": 1e9, "TB": 1e12, "PB": 1e15}[m[2]])
	if e != nil || n > 9007199254740991 {
		return 0, placeDenied
	}
	return uint64(n), nil
}

type resourceItem struct {
	Kind   string `json:"kind"`
	Space  string `json:"space"`
	Bytes  uint64 `json:"bytes"`
	Used   bool   `json:"used"`
	target string
	stamp  [32]byte
}

// Reads use the same pinned CLI and daemon as the Place. Never derive an
// inspect argument from an arbitrary df name.
func (h *placeHandle) resourceInventory() ([]resourceItem, error) {
	out, _, err := h.run([]string{"system", "df", "--verbose", "--format", "{{json .}}"}, "")
	var df struct {
		Volumes []struct{ Name, Size, Links string }
		Images  []struct{ ID, UniqueSize string }
	}
	if err != nil || json.Unmarshal([]byte(out), &df) != nil || df.Images == nil || df.Volumes == nil {
		return nil, placeDenied
	}
	items := []resourceItem{}
	prefix := "openchamber-tools-" + h.Owner + "-"
	names := map[string]bool{}
	for _, v := range df.Volumes {
		match := resourceVolume.FindStringSubmatch(v.Name)
		key, tools := strings.CutPrefix(v.Name, prefix)
		if match == nil && (!tools || !placeRef.MatchString(key)) {
			continue
		}
		if names[v.Name] || len(names) >= 512 {
			return nil, placeDenied
		}
		names[v.Name] = true
		raw, e := h.inspect("volume", v.Name)
		var entry struct {
			Name, Driver    string
			Options, Labels map[string]string
		}
		if e != nil || json.Unmarshal(raw, &entry) != nil || entry.Name != v.Name {
			return nil, placeDenied
		}
		l := entry.Labels
		if l["openchamber.space"] != "true" || l["openchamber.space.owner"] != h.Owner || entry.Driver != "local" || len(entry.Options) != 0 {
			continue
		}
		size, e := resourceBytes(v.Size)
		if e != nil {
			return nil, e
		}
		if match != nil {
			if l["openchamber.space.role"] == "volume" && l["openchamber.space.id"] == match[1] {
				items = append(items, resourceItem{Kind: "volume", Space: match[1], Bytes: size})
			}
			continue
		}
		if l["openchamber.space.role"] != "tools" || l["openchamber.space.tools.key"] != key || l["openchamber.space.id"] != "" {
			continue
		}
		kind := "old"
		if v.Name == h.tools() {
			kind = "tools"
		}
		if _, err := strconv.ParseUint(v.Links, 10, 64); err != nil {
			return nil, placeDenied
		}
		items = append(items, resourceItem{Kind: kind, Bytes: size, Used: v.Links != "0", target: v.Name, stamp: sha256.Sum256(raw)})
	}
	for _, role := range []string{"tools-fill", "tools-check"} {
		out, _, err = h.run([]string{"ps", "--all", "--filter", "label=openchamber.space=true", "--filter", "label=openchamber.space.owner=" + h.Owner, "--filter", "label=openchamber.space.role=" + role, "--format", "{{.Names}}"}, "")
		if err != nil {
			return nil, err
		}
		for _, name := range strings.Fields(out) {
			key, ok := strings.CutPrefix(name, prefix)
			key, suffix := strings.CutSuffix(key, strings.TrimPrefix(role, "tools"))
			if !ok || !suffix || !placeRef.MatchString(key) {
				continue
			}
			if len(items) >= 1022 {
				return nil, placeDenied
			}
			raw, e := h.inspect("container", name)
			var c struct {
				Id, Name string
				Config   struct{ Labels map[string]string }
				State    struct{ Status string }
			}
			if e != nil || json.Unmarshal(raw, &c) != nil || !placeHex.MatchString(c.Id) || c.Name != "/"+name {
				return nil, placeDenied
			}
			l := c.Config.Labels
			if l["openchamber.space"] == "true" && l["openchamber.space.owner"] == h.Owner && l["openchamber.space.role"] == role && l["openchamber.space.tools.key"] == key && l["openchamber.space.id"] == "" {
				if names[c.Id] || c.Id == h.Space || c.Id == h.Gate || c.State.Status == "" {
					return nil, placeDenied
				}
				names[c.Id] = true
				items = append(items, resourceItem{Kind: "container", target: c.Id, Used: c.State.Status != "exited" && c.State.Status != "created", stamp: sha256.Sum256(raw)})
			}
		}
	}
	for _, image := range []string{placeImage, resourceRetired} {
		text, msg, e := h.run([]string{"image", "inspect", image}, "")
		if e != nil {
			var exit *exec.ExitError
			if errors.As(e, &exit) && exit.ExitCode() == 1 && msg == "Error response from daemon: No such image: "+image && strings.TrimSpace(text) == "[]" {
				continue
			}
			return nil, e
		}
		var entries []struct {
			Id       string
			RepoTags []string
		}
		if json.Unmarshal([]byte(text), &entries) != nil || len(entries) != 1 || entries[0].Id == "" {
			return nil, placeDenied
		}
		kind := "image"
		if image == resourceRetired {
			kind = "retired"
			private := false
			for _, tag := range entries[0].RepoTags {
				if tag != image {
					private = true
				}
			}
			if private {
				continue
			}
		}
		users, _, e := h.run([]string{"ps", "--all", "--filter", "ancestor=" + image, "--format", "{{.Names}}"}, "")
		if e != nil {
			return nil, e
		}
		item := resourceItem{Kind: kind, Used: strings.TrimSpace(users) != "", target: image, stamp: sha256.Sum256([]byte(entries[0].Id))}
		found := false
		for _, row := range df.Images {
			if row.ID == entries[0].Id {
				if found {
					return nil, placeDenied
				}
				found = true
				item.Bytes, e = resourceBytes(row.UniqueSize)
				if e != nil {
					return nil, e
				}
			}
		}
		items = append(items, item)
	}
	return items, nil
}

// One local daemon and one base digest per server. The worker must not
// retain the request's lease, directory descriptor or credentials.
var resourcePull struct {
	sync.Mutex
	running, failed bool
}

func pullBaseImage() {
	_, _, err := (&placeHandle{}).run([]string{"pull", placeImage}, "")
	resourcePull.Lock()
	defer resourcePull.Unlock()
	resourcePull.running = false
	resourcePull.failed = err != nil
}

// Volumes have no immutable CLI identifier. Recheck the entire local
// volume record immediately before removal. Docker refuses linked volumes
// and running containers; never force or prune.
func (h *placeHandle) resourceRemoval(item resourceItem) ([]string, error) {
	switch item.Kind {
	case "container":
		if placeHex.MatchString(item.target) && item.target != h.Space && item.target != h.Gate {
			raw, err := h.inspect("container", item.target)
			if err == nil && len(raw) > 0 && sha256.Sum256(raw) == item.stamp {
				return []string{"rm", item.target}, nil
			}
		}
	case "old":
		raw, err := h.inspect("volume", item.target)
		if err == nil && item.target != h.tools() && len(raw) > 0 && sha256.Sum256(raw) == item.stamp {
			return []string{"volume", "rm", item.target}, nil
		}
	case "image", "retired":
		if item.target != placeImage && item.target != resourceRetired {
			return nil, placeDenied
		}
		raw, err := h.inspect("image", item.target)
		var image struct {
			Id                    string
			RepoTags, RepoDigests []string
		}
		if err != nil || json.Unmarshal(raw, &image) != nil || sha256.Sum256([]byte(image.Id)) != item.stamp ||
			!strings.HasPrefix(image.Id, "sha256:") || !placeHex.MatchString(strings.TrimPrefix(image.Id, "sha256:")) {
			return nil, placeDenied
		}
		for _, tag := range image.RepoTags {
			if tag != item.target {
				return nil, placeDenied
			}
		}
		if len(image.RepoDigests) != 1 {
			return nil, placeDenied
		}
		digest := strings.TrimPrefix(image.RepoDigests[0], "docker.io/library/")
		if digest == item.target {
			return []string{"image", "rm", item.target}, nil
		}
	}
	return nil, placeDenied
}

func (h *placeHandle) cleanResources(items []resourceItem, reply map[string]any) error {
	var total, freed uint64
	for _, item := range items {
		total += item.Bytes
		if total > 9007199254740991 {
			return placeDenied
		}
		// Reject ambiguous image aliases before touching any tools.
		if !item.Used && (item.Kind == "image" || item.Kind == "retired") {
			if _, err := h.resourceRemoval(item); err != nil {
				return err
			}
		}
	}
	kept := []map[string]string{}
	removedContainer := false
	for _, step := range []struct{ kind, label string }{
		{"container", "container"}, {"old", "tools"}, {"image", "image"}, {"retired", "image"},
	} {
		if step.kind == "old" && removedContainer {
			// A stopped filler may have held the last volume or image
			// reference. Refresh usage without adopting any new targets.
			fresh, err := h.resourceInventory()
			if err != nil {
				return err
			}
			current := make(map[string]resourceItem)
			for _, row := range fresh {
				current[row.target] = row
			}
			for i, row := range items {
				if row.Kind != "old" && row.Kind != "image" && row.Kind != "retired" {
					continue
				}
				now, ok := current[row.target]
				if !ok || now.Kind != row.Kind || now.stamp != row.stamp {
					return placeDenied
				}
				items[i].Used = now.Used
			}
		}
		for _, item := range items {
			if item.Kind != step.kind {
				continue
			}
			reason := "in_use"
			if !item.Used {
				args, err := h.resourceRemoval(item)
				if err != nil {
					return err
				}
				_, msg, err := h.run(args, "")
				if err == nil {
					if item.Kind == "container" {
						removedContainer = true
					}
					freed += item.Bytes
					continue
				}
				reason = "failed"
				if resourceInUse.MatchString(msg) {
					reason = "in_use"
				}
			}
			kept = append(kept, map[string]string{"kind": step.label, "reason": reason})
		}
	}
	reply["freed"], reply["kept"] = freed, kept
	return nil
}

func (h *placeHandle) resourceAction(op string) (any, error) {
	if op == "resourcesReady" {
		version, _, err := h.run([]string{"version", "--format", "{{.Server.Version}}"}, "")
		return err == nil && strings.TrimSpace(version) != "", nil
	}
	resourcePull.Lock()
	defer resourcePull.Unlock()
	if op != "resourcesDisk" && (h.ID == "" && h.State != "" || h.ID != "" && h.State != "running" && h.State != "stopped") {
		return nil, placeDenied
	}
	if op == "resourcesClean" && resourcePull.running {
		return map[string]string{"code": "image_pulling"}, nil
	}
	items, err := h.resourceInventory()
	if err != nil {
		return nil, err
	}
	reply := map[string]any{}
	switch op {
	case "resourcesDisk":
	case "resourcesClean":
		if err = h.cleanResources(items, reply); err != nil {
			return nil, err
		}
		items, err = h.resourceInventory()
		if err != nil {
			return nil, err
		}
	case "resourcesPull":
		if !resourcePull.running {
			resourcePull.running = true
			go pullBaseImage()
		}
	default:
		return nil, placeDenied
	}
	reply["items"], reply["pulling"] = items, resourcePull.running
	if resourcePull.failed {
		reply["failure"] = map[string]string{"code": "image_pull_failed", "message": "Could not download the base image."}
	}
	return reply, nil
}
