package main

import (
	"net/url"
	"testing"
)

func TestPublishedThemeSources(t *testing.T) {
	const root = "https://api.openchamber.dev/v1/gallery/themes/01234567-89ab-cdef-0123-456789abcdef/"
	for raw, allowed := range map[string]bool{
		"https://openchamber.dev/themes/a.octheme":                         true,
		root + "install.octheme":                                           true,
		root + "download.octheme?rev=2":                                    true,
		root + "preview.octheme":                                           false,
		root + "install%2eoctheme":                                         false,
		"https://api.openchamber.dev/v1/gallery/handoff":                   false,
		"https://api.openchamber.dev/v1/gallery/themes/id/install.octheme": false,
		"https://draft.openchamber.dev/file":                               false,
		"https://user@openchamber.dev/file":                                false,
		"https://openchamber.dev:8080/file":                                false,
		"http://openchamber.dev/file":                                      false,
	} {
		u, err := url.Parse(raw)
		if err != nil || themeHost(u, false) != allowed || themeHost(u, true) {
			t.Errorf("unexpected theme source decision for %s", raw)
		}
	}
}
