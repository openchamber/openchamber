// Write a host-independent archive with no filesystem timestamps or paths.
package main

import (
	"archive/zip"
	"io/fs"
	"log"
	"os"
)

func check(err error) {
	if err != nil {
		log.Fatal(err)
	}
}

func main() {
	f, err := os.OpenFile("checks.zip", os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	check(err)
	w := zip.NewWriter(f)
	for _, root := range []string{"data", "server"} {
		check(fs.WalkDir(os.DirFS("."), root, func(path string, d fs.DirEntry, err error) error {
			if err != nil || d.IsDir() {
				return err
			}
			if !d.Type().IsRegular() {
				return fs.ErrInvalid
			}
			body, err := os.ReadFile(path)
			if err != nil {
				return err
			}
			entry, err := w.CreateHeader(&zip.FileHeader{Name: path, Method: zip.Store})
			if err != nil {
				return err
			}
			_, err = entry.Write(body)
			return err
		}))
	}
	check(w.Close())
	check(f.Close())
}
