package main

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"syscall"
	"unsafe"
)

var (
	spool            = syscall.NewLazyDLL("winspool.drv")
	pEnumPrinters    = spool.NewProc("EnumPrintersW")
	pOpenPrinter     = spool.NewProc("OpenPrinterW")
	pClosePrinter    = spool.NewProc("ClosePrinter")
	pStartDocPrinter = spool.NewProc("StartDocPrinterW")
	pEndDocPrinter   = spool.NewProc("EndDocPrinter")
	pAbortPrinter    = spool.NewProc("AbortPrinter")
	pStartPage       = spool.NewProc("StartPagePrinter")
	pEndPage         = spool.NewProc("EndPagePrinter")
	pWritePrinter    = spool.NewProc("WritePrinter")
	pMessageBox      = syscall.NewLazyDLL("user32.dll").NewProc("MessageBoxW")
)

type printerInfo4 struct { // PRINTER_INFO_4W
	name, server *uint16
	attributes   uint32
}
type docInfo1 struct { // DOC_INFO_1W
	name, output, datatype *uint16
}

func u16(s string) *uint16 { // printer names cannot hold NUL; cut there instead of failing
	p, err := syscall.UTF16PtrFromString(s)
	if err != nil {
		p, _ = syscall.UTF16PtrFromString("?")
	}
	return p
}

func goStr(p *uint16) string {
	if p == nil {
		return ""
	}
	var b []uint16
	for ; *p != 0; p = (*uint16)(unsafe.Pointer(uintptr(unsafe.Pointer(p)) + 2)) {
		b = append(b, *p)
	}
	return syscall.UTF16ToString(b)
}

func printers() ([]string, error) {
	const flags = 2 | 4 // local + connections
	var need, n uint32
	pEnumPrinters.Call(flags, 0, 4, 0, 0, uintptr(unsafe.Pointer(&need)), uintptr(unsafe.Pointer(&n)))
	out := []string{}
	if need == 0 {
		return out, nil
	}
	buf := make([]uint64, need/8+1) // aligned
	r, _, e := pEnumPrinters.Call(flags, 0, 4, uintptr(unsafe.Pointer(&buf[0])), uintptr(len(buf)*8), uintptr(unsafe.Pointer(&need)), uintptr(unsafe.Pointer(&n)))
	if r == 0 {
		return nil, fmt.Errorf("EnumPrinters: %v", e)
	}
	size := unsafe.Sizeof(printerInfo4{})
	for i := uintptr(0); i < uintptr(n); i++ {
		out = append(out, goStr((*printerInfo4)(unsafe.Pointer(uintptr(unsafe.Pointer(&buf[0]))+i*size)).name))
	}
	sort.Strings(out)
	return out, nil
}

func printRaw(printer, title string, data []byte) error {
	var h uintptr
	if r, _, e := pOpenPrinter.Call(uintptr(unsafe.Pointer(u16(printer))), uintptr(unsafe.Pointer(&h)), 0); r == 0 {
		return fmt.Errorf("no se puede abrir la impresora: %v", e)
	}
	defer pClosePrinter.Call(h)
	doc := docInfo1{name: u16(title), datatype: u16("RAW")}
	r, _, e := pStartDocPrinter.Call(h, 1, uintptr(unsafe.Pointer(&doc)))
	if r == 0 { // XPS-based (v4) drivers want this name for raw bytes
		doc.datatype = u16("XPS_PASS")
		if r, _, _ = pStartDocPrinter.Call(h, 1, uintptr(unsafe.Pointer(&doc))); r == 0 {
			return fmt.Errorf("StartDoc: %v", e)
		}
	}
	if r, _, e = pStartPage.Call(h); r == 0 {
		pAbortPrinter.Call(h)
		return fmt.Errorf("StartPage: %v", e)
	}
	for len(data) > 0 {
		var n uint32
		r, _, e = pWritePrinter.Call(h, uintptr(unsafe.Pointer(&data[0])), uintptr(len(data)), uintptr(unsafe.Pointer(&n)))
		if r == 0 || n == 0 {
			pAbortPrinter.Call(h)
			return fmt.Errorf("WritePrinter: %v", e)
		}
		data = data[n:]
	}
	pEndPage.Call(h)
	if r, _, e = pEndDocPrinter.Call(h); r == 0 {
		return fmt.Errorf("EndDoc: %v", e)
	}
	return nil
}

// openPage shows the page in its own window: Chrome first (the staff login lives there), then Edge.
func openPage(url string) {
	for _, exe := range []string{`Google\Chrome\Application\chrome.exe`, `Microsoft\Edge\Application\msedge.exe`} {
		for _, env := range []string{"ProgramFiles", "ProgramW6432", "ProgramFiles(x86)", "LocalAppData"} {
			if d := os.Getenv(env); d != "" {
				p := filepath.Join(d, exe)
				if _, err := os.Stat(p); err == nil && exec.Command(p, "--app="+url).Start() == nil {
					return
				}
			}
		}
	}
	exec.Command("rundll32", "url.dll,FileProtocolHandler", url).Start()
}

func fail(msg string) {
	pMessageBox.Call(0, uintptr(unsafe.Pointer(u16(msg))), uintptr(unsafe.Pointer(u16("Comandas Sol"))), 0x10)
	os.Exit(1)
}
