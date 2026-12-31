// Stage the optional ONNX distribution without importing or executing its contents.
package main

import (
	"archive/tar"
	"archive/zip"
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"embed"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"hash/crc32"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"syscall"
)

//go:embed linux-x64.json voices.b64
var inputs embed.FS

func check(err error) {
	if err != nil {
		panic(err)
	}
}
func get[T any](v T, err error) T { check(err); return v }
func require(ok bool, reason string) {
	if !ok {
		panic(reason)
	}
}
func write(path string, source io.Reader) string {
	check(os.MkdirAll(filepath.Dir(path), 0700))
	out := get(os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600))
	h := sha256.New()
	_, err := io.Copy(io.MultiWriter(out, h), source)
	check(out.Close())
	check(err)
	return fmt.Sprintf("%x", h.Sum(nil))
}

// NumPy savez uses a ZIP64 local header and a short central directory.
func voices(path string) {
	values := get(base64.StdEncoding.Strict().DecodeString(strings.TrimSpace(string(get(inputs.ReadFile("voices.b64"))))))
	require(fmt.Sprintf("%x", sha256.Sum256(values)) == "1f8b68e72a6ea5e35a0d2e6cbf8604b5ec83a97375106586e6c0ec566cccbad2", "unexpected voice vectors")
	var names []byte
	for _, name := range []string{"tetiana", "mykyta", "oleksa"} {
		for _, c := range name + strings.Repeat("\x00", 7-len(name)) {
			names = binary.LittleEndian.AppendUint32(names, uint32(c))
		}
	}
	out := get(os.Create(path))
	z := zip.NewWriter(out)
	add := func(key, dtype, shape string, data []byte) {
		header := fmt.Sprintf("{'descr': '%s', 'fortran_order': False, 'shape': %s, }", dtype, shape)
		header += strings.Repeat(" ", 63-(10+len(header))%64) + "\n"
		raw := binary.LittleEndian.AppendUint16([]byte("\x93NUMPY\x01\x00"), uint16(len(header)))
		raw = append(append(raw, header...), data...)
		size := uint64(len(raw))
		extra := binary.LittleEndian.AppendUint64([]byte{1, 0, 16, 0}, size)
		h := &zip.FileHeader{Name: key + ".npy", ReaderVersion: 45, CreatorVersion: 3<<8 | 45, ModifiedDate: 33, ExternalAttrs: 0600 << 16, CRC32: crc32.ChecksumIEEE(raw), CompressedSize64: size, UncompressedSize64: size, Extra: binary.LittleEndian.AppendUint64(extra, size)}
		w := get(z.CreateRaw(h))
		_, err := w.Write(raw)
		check(err)
		h.Extra = nil
	}
	add("names", "<U7", "(3,)", names)
	add("values", "<f4", "(3, 256)", values)
	check(z.Close())
	check(out.Close())
	require(get(os.Stat(path)).Size() == 3664, "invalid voice archive length")
}

func unpack(root string) {
	path := root + "/python.tar.gz"
	file := get(os.Open(path))
	gz := get(gzip.NewReader(file))
	reader := tar.NewReader(gz)
	for {
		member, err := reader.Next()
		if err == io.EOF {
			break
		}
		check(err)
		if member.Typeflag != tar.TypeReg {
			continue
		}
		name := strings.TrimPrefix(member.Name, "./")
		require(fs.ValidPath(name) && strings.HasPrefix(name, "python/"), "unexpected interpreter entry: "+name)
		write(root+"/"+name, reader)
	}
	check(gz.Close())
	check(file.Close())
	check(os.Remove(path))
	check(os.Chmod(root+"/python/bin/python3.11", 0700))
	for _, file := range get(os.ReadDir(root)) {
		if !strings.HasSuffix(file.Name(), ".whl") {
			continue
		}
		path := root + "/" + file.Name()
		z := get(zip.OpenReader(path))
		for _, entry := range z.File {
			if entry.FileInfo().IsDir() {
				continue
			}
			require(fs.ValidPath(entry.Name) && entry.Mode().IsRegular(), "unexpected wheel entry")
			f := get(entry.Open())
			write(root+"/runtime/"+entry.Name, f)
			check(f.Close())
		}
		check(z.Close())
		check(os.Remove(path))
	}
	exists := func(name string) bool {
		info, err := os.Stat(root + "/runtime/" + name)
		return err == nil && info.Mode().IsRegular()
	}
	require(exists("numpy/__init__.py") && exists("onnxruntime/__init__.py") && (exists("holos_onnx.py") || exists("holos_onnx/__init__.py")), "incomplete Holos runtime")
}

func main() {
	defer func() {
		if err := recover(); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
	}()
	syscall.Umask(0077)
	require(len(os.Args) == 3, "usage: prepare INPUT LIBEXEC")
	target := os.Args[2] + "/holos-uk-v1-linux-x64-onnx"
	_, err := os.Lstat(target)
	require(os.IsNotExist(err), "expected new target")
	root := get(os.MkdirTemp(os.Args[2], ".holos-"))
	defer os.RemoveAll(root)
	var assets map[string][3]json.RawMessage
	check(json.Unmarshal(get(inputs.ReadFile("linux-x64.json")), &assets))
	missing, total := 0, 0
	for name, pin := range assets {
		path := filepath.Join(os.Args[1], name)
		var url, sha string
		var size int
		check(json.Unmarshal(pin[0], &url))
		check(json.Unmarshal(pin[1], &size))
		check(json.Unmarshal(pin[2], &sha))
		if info, err := os.Lstat(path); err == nil && info.Mode().IsRegular() && info.Size() == int64(size) {
			f := get(os.Open(path))
			actual := write(root+"/"+name, f)
			check(f.Close())
			if actual == sha {
				continue
			}
		}
		fmt.Printf("Missing or invalid: %s %d %s %s\n", name, size, sha, url)
		missing++
		total += size
	}
	require(missing == 0, fmt.Sprintf("Need %d files (%d bytes)", missing, total))
	unpack(root)
	voices(root + "/voices.npz")
	var files []string
	check(filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err == nil && !d.IsDir() {
			files = append(files, get(filepath.Rel(root, path)))
		}
		return err
	}))
	slices.Sort(files)
	var sums bytes.Buffer
	for _, name := range files {
		f := get(os.Open(root + "/" + name))
		h := sha256.New()
		_, err := io.Copy(h, f)
		check(f.Close())
		check(err)
		fmt.Fprintf(&sums, "%x  %s\n", h.Sum(nil), name)
	}
	write(root+"/SHA256SUMS", &sums)
	check(os.Rename(root, target))
	fmt.Println(target)
}
