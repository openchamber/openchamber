// The field order is part of the approval digest. Keep user JSON in source
// order, rejecting duplicate names, including those inside nested objects.
package main

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/json/jsontext"
	"encoding/json/v2"
	"fmt"
	"io"
	"io/fs"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
)

type object map[string]jsontext.Value
type account struct {
	Kind        string         `json:"kind"`
	Port        int            `json:"port"`
	CA          string         `json:"ca"`
	Integration jsontext.Value `json:"integration"`
}
type actions struct {
	Files    bool     `json:"files"`
	Model    bool     `json:"model"`
	Marks    bool     `json:"marks"`
	Mentions string   `json:"mentions"`
	Sockets  []string `json:"sockets"`
	Plugin   string   `json:"plugin,omitempty"`
}
type pin struct {
	ID         string         `json:"id"`
	Directory  string         `json:"directory"`
	Manifest   string         `json:"manifest"`
	Panel      string         `json:"panel"`
	Entry      string         `json:"entry"`
	Launcher   string         `json:"launcher,omitempty"`
	Executable string         `json:"executable,omitempty"`
	Allowed    bool           `json:"allowed"`
	Settings   jsontext.Value `json:"settings"`
	Wake       bool           `json:"wake"`
	Version    string         `json:"version"`
	Snapshot   bool           `json:"snapshot,omitzero"`
	Origin     string         `json:"origin,omitempty"`
	Previous   string         `json:"previous,omitempty"`
	Commit     string         `json:"commit,omitempty"`
	Archive    string         `json:"archive,omitempty"`
	Account    *account       `json:"account,omitempty"`
	Notify     bool           `json:"notify"`
	Actions    actions        `json:"actions"`
}

func need(ok bool, reason string) {
	if !ok {
		log.Fatal(reason)
	}
}
func check(err error) {
	if err != nil {
		log.Fatal(err)
	}
}
func get[T any](v T, err error) T { check(err); return v }
func decode[T any](data []byte) T { var v T; check(json.Unmarshal(data, &v)); return v }
func digest(data []byte) string   { return fmt.Sprintf("%x", sha256.Sum256(data)) }
func read(path string, limit int64) []byte {
	f := get(os.Open(path))
	defer f.Close()
	need(get(f.Stat()).Mode().IsRegular(), "expected regular file: "+path)
	data := get(io.ReadAll(io.LimitReader(f, limit+1)))
	need(int64(len(data)) <= limit, "oversized entry: "+path)
	return data
}

func mirror(source, dest string) {
	need(get(filepath.EvalSymlinks(source)) == source && filepath.IsAbs(source), "expected local mirror")
	for _, name := range []string{"objects", "refs"} {
		need(get(os.Stat(filepath.Join(source, name))).IsDir(), "expected bare repository")
	}
	check(os.Mkdir(dest, 0700))
	remaining := int64(268435456)
	for _, name := range []string{"HEAD", "refs", "objects", "packed-refs", "shallow"} {
		path := filepath.Join(source, name)
		if _, err := os.Lstat(path); os.IsNotExist(err) && name != "HEAD" {
			continue
		}
		check(filepath.WalkDir(path, func(p string, d fs.DirEntry, err error) error {
			if err != nil {
				return err
			}
			out := filepath.Join(dest, get(filepath.Rel(source, p)))
			if d.IsDir() {
				return os.Mkdir(out, 0700)
			}
			need(d.Type().IsRegular() && d.Name() != "alternates" && d.Name() != "http-alternates", "invalid mirror entry: "+p)
			data := read(p, remaining)
			remaining -= int64(len(data))
			return os.WriteFile(out, data, 0600)
		}))
	}
	check(os.WriteFile(dest+"/config", []byte("[core]\n\trepositoryformatversion = 0\n\tbare = true\n"), 0600))
}

func archive(data []byte, files map[string][]byte) {
	z := get(zip.NewReader(bytes.NewReader(data), int64(len(data))))
	need(len(z.File) == 3, "unexpected archive members")
	for _, entry := range z.File {
		expected, ok := files[entry.Name]
		need(ok && entry.Mode().IsRegular() && entry.UncompressedSize64 <= 8388608, "invalid guest archive member")
		f := get(entry.Open())
		actual := get(io.ReadAll(io.LimitReader(f, 8388609)))
		check(f.Close())
		need(bytes.Equal(actual, expected), "archive differs from approved package")
		delete(files, entry.Name)
	}
}

func main() {
	log.SetFlags(0)
	need(len(os.Args) >= 2, "usage: package --check|STAGE DIR ...")
	out := os.Args[1]
	stage := out != "--check"
	expected, pinned := os.LookupEnv("OC_GUEST_CATALOG_SHA256")
	policy := map[string]object{}
	if path := os.Getenv("OC_GUEST_RELEASE_POLICY"); path != "" {
		policy = decode[map[string]object](get(os.ReadFile(path)))
	}
	if stage {
		out = get(filepath.EvalSymlinks(out))
		check(os.Mkdir(out+"/guest-packages", 0700))
		check(os.WriteFile(out+"/bun", get(os.ReadFile(get(exec.LookPath("bun")))), 0700))
	}
	pins := []pin{}
	mirrors, snapshots := map[string]string{}, map[string]string{}
	for _, arg := range os.Args[2:] {
		source := get(filepath.Abs(arg))
		name := filepath.Base(source)
		need(regexp.MustCompile(`^[a-z][a-z0-9-]{0,127}$`).MatchString(name), "expected portable package folder")
		if !stage && !pinned {
			if info, err := os.Stat(filepath.Join(filepath.Dir(source), "catalog.json")); err == nil && info.Mode().IsRegular() {
				log.Fatal("Set OC_GUEST_CATALOG_SHA256 to the approved digest when reusing a guest catalog.")
			}
		}
		dest := out + "/guest-packages/" + name
		if stage {
			check(os.Mkdir(dest, 0700))
		}
		take := func(rel string) []byte {
			path := filepath.Join(source, rel)
			need(get(filepath.EvalSymlinks(path)) == path && get(os.Lstat(path)).Mode().IsRegular(), "invalid guest entry")
			data := read(path, 8388608)
			if stage {
				check(os.WriteFile(filepath.Join(dest, rel), data, 0600))
			}
			return data
		}
		files := map[string][]byte{"package.json": take("package.json"), "index.html": take("index.html"), "service.mjs": take("service.mjs")}
		spec := decode[object](files["package.json"])
		c := decode[object](decode[object](spec["openchamber"])["contributes"])
		id := decode[string](decode[object](c["panel"])["id"])
		need(!slices.Contains([]string{"upload", "updates", "marks", "mentions", "sync-removals"}, id), "reserved guest route")
		fields := policy[name]
		delete(policy, name)
		for key := range fields {
			need(slices.Contains([]string{"archive", "origin", "previous", "ca", "snapshot", "commit", "repository"}, key), "unknown installer field: "+key)
		}
		p := pin{ID: id, Directory: name, Manifest: digest(files["package.json"]), Panel: digest(files["index.html"]), Entry: digest(files["service.mjs"]), Allowed: true, Settings: c["settings"], Wake: c["waits"] != nil, Version: decode[string](spec["version"])}
		if p.Settings == nil {
			p.Settings = jsontext.Value("[]")
		}
		if fields["origin"] != nil {
			p.Origin = decode[string](fields["origin"])
			need(p.Origin != "", "empty origin")
			if fields["previous"] != nil {
				previous := decode[string](fields["previous"])
				for _, prior := range pins {
					if prior.Directory == previous && prior.ID == id && prior.Origin == p.Origin {
						p.Previous = prior.Manifest
						break
					}
				}
				need(p.Previous != "", "unrelated release")
			}
		}
		if fields["snapshot"] != nil {
			need(decode[bool](fields["snapshot"]) && p.Origin != "" && !strings.Contains(p.Origin, "#") && fields["archive"] == nil && fields["commit"] == nil && fields["repository"] == nil, "expected explicit offline origin")
			previous, exists := snapshots[p.Origin]
			need(exists == (fields["previous"] != nil) && (!exists || previous == decode[string](fields["previous"])), "expected single ordered snapshot chain")
			snapshots[p.Origin] = name
			p.Snapshot = true
		}
		need((fields["commit"] == nil) == (fields["repository"] == nil), "commit needs local repository")
		if fields["commit"] != nil {
			p.Commit = decode[string](fields["commit"])
			need(p.Origin != "" && !strings.Contains(p.Origin, "#") && regexp.MustCompile(`^[0-9a-f]{40}$`).MatchString(p.Commit), "invalid release commit")
			repo := decode[string](fields["repository"])
			if prior, ok := mirrors[p.Origin]; ok {
				need(prior == repo, "one origin has two repositories")
			} else {
				if stage {
					mirror(repo, out+"/guest-packages/"+digest([]byte(p.Origin))+".git")
				}
				mirrors[p.Origin] = repo
			}
		}
		if fields["archive"] != nil {
			data := read(decode[string](fields["archive"]), 52428800)
			archive(data, files)
			p.Archive = digest(data)
			if stage {
				check(os.WriteFile(dest+"/source.zip", data, 0600))
			}
		}
		if raw := c["integration"]; raw != nil {
			integration := decode[object](raw)
			kind := "token"
			if integration["oauth"] != nil {
				kind = "oauth"
			}
			url := decode[string](decode[object](integration[kind])["apiOrigin"])
			m := regexp.MustCompile(`^https://localhost:([0-9]{4,5})$`).FindStringSubmatch(url)
			need(m != nil && fields["ca"] != nil, "expected local endpoint and independently approved CA")
			ca := strings.ReplaceAll(string(get(os.ReadFile(decode[string](fields["ca"])))), "\r\n", "\n")
			p.Account = &account{kind, get(strconv.Atoi(m[1])), ca, raw}
		}
		if c["capabilities"] != nil {
			caps := decode[[]string](c["capabilities"])
			p.Notify = slices.Contains(caps, "notify")
			p.Actions.Files = slices.Contains(caps, "files")
			p.Actions.Model = slices.Contains(caps, "model")
		}
		if c["marks"] != nil {
			p.Actions.Marks = decode[bool](c["marks"])
		}
		if c["mentions"] != nil {
			p.Actions.Mentions = decode[struct {
				Label string `json:"label"`
			}](c["mentions"]).Label
		}
		service := decode[struct {
			Permissions struct {
				Sockets []struct {
					ID string `json:"id"`
				} `json:"sockets"`
			} `json:"permissions"`
		}](c["service"])
		for _, s := range service.Permissions.Sockets {
			p.Actions.Sockets = append(p.Actions.Sockets, s.ID)
		}
		if c["opencodePlugin"] != nil {
			need(p.Archive == "", "invalid plugin")
			if stage {
				check(os.Mkdir(dest+"/plugin", 0700))
			}
			p.Actions.Plugin = digest(take("plugin/index.mjs"))
		}
		pins = append(pins, p)
	}
	need(len(policy) == 0, "unknown release directory")
	for _, p := range pins {
		need(snapshots[p.Origin] == "" || p.Snapshot, "mixed snapshot sources")
	}
	data := get(json.Marshal(pins))
	actual := digest(data)
	need(!pinned || len(pins) > 0 && expected == actual, "guest catalog mismatch: "+actual)
	if !stage {
		fmt.Println(actual)
		return
	}
	check(os.WriteFile(out+"/guest-packages/catalog.json", data, 0600))
	for i := range pins {
		pins[i].Launcher = "launch.mjs"
		pins[i].Executable = "a0327ba49981d67cb3944ecbcd0ab0feb1816cee420721966c9a3860bf4a5486"
	}
	check(os.WriteFile(out+"/include/oc_guests.inc", fmt.Appendf(nil, "[1] = %q,\n[2] = %q,\n", actual, digest(get(json.Marshal(pins)))), 0600))
}
