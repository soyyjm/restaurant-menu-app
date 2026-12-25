//go:build !windows

package main

// Development stand-in: "prints" into files so the page and the bytes can be checked without Windows.

import (
	"fmt"
	"os"
	"path/filepath"
	"time"
)

func printers() ([]string, error) {
	return []string{"Microsoft Print to PDF", "XP-80C Postres", "XP-80C caja"}, nil
}

func printRaw(printer, title string, data []byte) error {
	if printer != "XP-80C Postres" && printer != "XP-80C caja" {
		return fmt.Errorf("no se puede abrir la impresora")
	}
	return os.WriteFile(filepath.Join(os.Getenv("OUT"), fmt.Sprintf("%d-%s.bin", time.Now().UnixNano(), printer)), data, 0o644)
}

func openPage(string) {}
func fail(msg string) { fmt.Println(msg); os.Exit(1) }
