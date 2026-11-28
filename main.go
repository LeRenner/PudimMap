package main

import (
	"embed"
	"fmt"
	"io/fs"
	"log"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"
)

//go:embed site/*
var assets embed.FS

func serveArchive(root *os.Root, name string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		file, err := root.Open(name)
		if err != nil {
			http.NotFound(w, r)
			return
		}
		defer file.Close()
		info, err := file.Stat()
		if err != nil || !info.Mode().IsRegular() {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Accept-Ranges", "bytes")
		if r.Method != http.MethodHead {
			pair, hasUnit := strings.CutPrefix(r.Header.Get("Range"), "bytes=")
			first, last, hasEnd := strings.Cut(pair, "-")
			start, startErr := strconv.ParseUint(first, 10, 63)
			end, endErr := strconv.ParseUint(last, 10, 63)
			// Cap each request so the public tile endpoint cannot serve the entire archive.
			if !hasUnit || !hasEnd || startErr != nil || endErr != nil ||
				start > end || end >= uint64(info.Size()) || end-start >= 16<<20 {
				w.Header().Set("Content-Range", fmt.Sprintf("bytes */%d", info.Size()))
				http.Error(w, "A single byte range up to 16 MiB is required", http.StatusRequestedRangeNotSatisfiable)
				return
			}
			// A mismatched If-Range can otherwise downgrade a partial request to a full response.
			r.Header.Del("If-Range")
		}
		w.Header().Set("Content-Type", "application/octet-stream")
		w.Header().Set("Cache-Control", "no-cache, no-transform")
		w.Header().Set("ETag", fmt.Sprintf("\"%x-%x\"", info.Size(), info.ModTime().UnixNano()))
		http.ServeContent(w, r, name, info.ModTime(), file)
	}
}

func main() {
	site, err := fs.Sub(assets, "site")
	if err != nil {
		log.Fatal(err)
	}

	archives, err := os.OpenRoot("/map-data")
	if err != nil {
		log.Fatal(err)
	}
	defer archives.Close()

	files := http.FileServerFS(site)
	mux := http.NewServeMux()
	mux.Handle("GET /{$}", files)
	for _, path := range []string{"/map.js", "/styles.css", "/plane.svg", "/flights.json", "/pins.json", "/map-style.json", "/map-coverage.json"} {
		mux.Handle("GET "+path, files)
	}
	for _, prefix := range []string{"/vendor/", "/map-assets/", "/licenses/"} {
		mux.Handle("GET "+prefix, files)
	}
	mux.Handle("GET /tiles/world.pmtiles", serveArchive(archives, "world.pmtiles"))
	mux.Handle("GET /tiles/airports.pmtiles", serveArchive(archives, "airports.pmtiles"))
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusNoContent)
	})
	mux.HandleFunc("GET /readyz", func(w http.ResponseWriter, _ *http.Request) {
		for _, name := range []string{"world.pmtiles", "airports.pmtiles"} {
			info, err := archives.Stat(name)
			if err != nil || !info.Mode().IsRegular() || info.Size() < 127 {
				http.Error(w, "Map data unavailable", http.StatusServiceUnavailable)
				return
			}
		}
		w.WriteHeader(http.StatusNoContent)
	})

	server := &http.Server{
		Addr: ":8080",
		Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; worker-src 'self'; connect-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'none'")
			w.Header().Set("Referrer-Policy", "no-referrer")
			w.Header().Set("X-Content-Type-Options", "nosniff")
			w.Header().Set("Permissions-Policy", "camera=(), geolocation=(), microphone=()")
			w.Header().Set("Cache-Control", "no-cache")
			mux.ServeHTTP(w, r)
		}),
		MaxHeaderBytes:    16 << 10,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      15 * time.Second,
		IdleTimeout:       30 * time.Second,
	}
	log.Fatal(server.ListenAndServe())
}
