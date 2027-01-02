//go:build cgo

package main

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
)

// Another port is another origin: fetch gives it no credentials, and nothing after it either.
func TestOutsideRedirectKeepsCredentialsAtHome(t *testing.T) {
	heard := map[string]string{}
	note := func(name string, next func() string) *httptest.Server {
		return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			heard[name+r.URL.Path] = r.Header.Get("Authorization") + r.Header.Get("Cookie")
			if to := next(); to != "" && r.URL.Path != "/end" {
				if name == "home" && r.URL.Path == "/start" {
					to = "/here"
				}
				http.Redirect(w, r, to, http.StatusFound)
			}
		}))
	}
	var home, away *httptest.Server
	away = note("away", func() string { return home.URL + "/end" })
	home = note("home", func() string { return away.URL + "/there" })
	defer home.Close()
	defer away.Close()
	reply, _ := outsideFetch(context.Background(), outsideRequest{URL: home.URL + "/start", Method: "GET", Follow: true, TimeoutMS: 5000, Limit: 1000, Headers: [][2]string{{"Authorization", "a"}, {"Cookie", "b"}}}, nil)
	if reply.Error != "" || heard["home/start"] != "ab" || heard["home/here"] != "ab" || heard["away/there"] != "" || heard["home/end"] != "" {
		t.Fatal(reply.Error, heard)
	}
}

// fetch sends a PUT again with its body after 301 and after the 307 that follows it. Go alone would send a GET.
func TestRedirectedPutKeepsItsBody(t *testing.T) {
	heard := []string{}
	var home *httptest.Server
	home = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		heard = append(heard, r.Method+" "+string(body)+" "+r.Header.Get("Content-Type"))
		switch r.URL.Path {
		case "/start":
			http.Redirect(w, r, home.URL+"/second", http.StatusMovedPermanently)
		case "/second":
			http.Redirect(w, r, home.URL+"/third", http.StatusTemporaryRedirect)
		case "/third":
			http.Redirect(w, r, home.URL+"/end", http.StatusSeeOther)
		}
	}))
	defer home.Close()
	outsideFetch(context.Background(), outsideRequest{URL: home.URL + "/start", Method: "PUT", HasBody: true, Follow: true, TimeoutMS: 5000, Limit: 1000, Headers: [][2]string{{"Content-Type", "text/x"}}}, []byte("words"))
	if want := "[PUT words text/x PUT words text/x PUT words text/x GET  ]"; fmt.Sprint(heard) != want {
		t.Fatal(heard)
	}
}
