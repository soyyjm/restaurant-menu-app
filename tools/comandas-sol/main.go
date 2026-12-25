// Comandas Sol: a small bridge for the restaurant's till computer (Windows).
//
// Double-click it: it opens the table picker (menusol.netlify.app/fiestas.html#slips) in its own window
// and waits on 127.0.0.1 for slips. The page draws each slip as ESC/POS bytes; this program only hands
// those bytes to the Windows printer the page names, so nothing asks for a printer or a paper size.
//
// It listens on this computer only and answers only the site below.
package main

import (
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"sync"
	"sync/atomic"
	"time"
)

const (
	version = "1.0"
	addr    = "127.0.0.1:17890"
	site    = "https://menusol.netlify.app"
	page    = site + "/fiestas.html#slips"
	maxBody = 4 << 20
	idle    = 14 * time.Hour // nobody used it for this long: quit
)

var lastUse int64

type job struct {
	Printer string `json:"printer"`
	Title   string `json:"title"`
	Data    []byte `json:"data"` // base64 in the JSON
}

func reply(w http.ResponseWriter, code int, v interface{}) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(code)
	json.NewEncoder(w).Encode(v)
}

func handler() http.Handler {
	var one sync.Mutex // one slip at a time, so two tables never mix on the paper
	mux := http.NewServeMux()
	mux.HandleFunc("/status", func(w http.ResponseWriter, r *http.Request) {
		names, err := printers()
		if err != nil {
			log.Print("printers: ", err)
			reply(w, 500, map[string]string{"error": err.Error()})
			return
		}
		reply(w, 200, map[string]interface{}{"app": "comandas-sol", "version": version, "printers": names})
	})
	mux.HandleFunc("/print", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			reply(w, 405, map[string]string{"error": "POST only"})
			return
		}
		var j job
		if err := json.NewDecoder(io.LimitReader(r.Body, maxBody)).Decode(&j); err != nil || j.Printer == "" || len(j.Data) == 0 {
			reply(w, 400, map[string]string{"error": "bad job"})
			return
		}
		one.Lock()
		err := printRaw(j.Printer, j.Title, j.Data)
		one.Unlock()
		log.Printf("%q -> %q, %d bytes, err=%v", j.Title, j.Printer, len(j.Data), err)
		if err != nil {
			reply(w, 500, map[string]string{"error": err.Error()})
			return
		}
		reply(w, 200, map[string]bool{"ok": true})
	})
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// Only our own page, and only under this address (blocks other sites and DNS rebinding).
		if r.Header.Get("Origin") != site || r.Host != addr {
			reply(w, 403, map[string]string{"error": "forbidden"})
			return
		}
		h := w.Header()
		h.Set("Access-Control-Allow-Origin", site)
		h.Set("Access-Control-Allow-Methods", "GET, POST")
		h.Set("Access-Control-Allow-Headers", "Content-Type")
		h.Set("Access-Control-Allow-Private-Network", "true")
		h.Set("Vary", "Origin")
		h.Set("Cache-Control", "no-store")
		if r.Method == http.MethodOptions {
			w.WriteHeader(204)
			return
		}
		atomic.StoreInt64(&lastUse, time.Now().Unix())
		mux.ServeHTTP(w, r)
	})
}

func main() {
	if dir, err := os.UserCacheDir(); err == nil {
		dir = filepath.Join(dir, "ComandasSol")
		os.MkdirAll(dir, 0o755)
		if f, err := os.OpenFile(filepath.Join(dir, "log.txt"), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o644); err == nil {
			log.SetOutput(f)
		}
	}
	l, err := net.Listen("tcp", addr)
	if err != nil { // already running: just open the window again
		log.Print("listen: ", err)
		openPage(page)
		return
	}
	log.Print("start ", version)
	atomic.StoreInt64(&lastUse, time.Now().Unix())
	go func() {
		for range time.Tick(time.Minute) {
			if time.Since(time.Unix(atomic.LoadInt64(&lastUse), 0)) > idle {
				log.Print("idle, bye")
				os.Exit(0)
			}
		}
	}()
	if len(os.Args) < 2 || os.Args[1] != "-quiet" {
		go openPage(page)
	}
	srv := &http.Server{Handler: handler(), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second}
	fail(fmt.Sprint(srv.Serve(l)))
}
