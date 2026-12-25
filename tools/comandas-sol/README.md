# Comandas Sol

Small Windows program for the till computer. It opens `fiestas.html#slips` in its own Chrome window and sends
each slip to the printer chosen on that page (COCINA / SALA) as raw ESC/POS, cut included.

Build (go1.20 keeps Windows 7 and 8 working):

    GOTOOLCHAIN=go1.20.14 GOOS=windows GOARCH=386 go build -trimpath -ldflags="-s -w -H=windowsgui" -o ComandasSol.exe .

It listens on 127.0.0.1:17890 only and answers only https://menusol.netlify.app. Log: `%LOCALAPPDATA%\ComandasSol\log.txt`.
On macOS/Linux `go build` makes a stand-in that writes the bytes to files in `$OUT`.
