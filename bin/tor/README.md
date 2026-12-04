# Bundled Tor runtime

Ghost mode starts only the Tor executable shipped with the application and
routes the isolated `persist:ghost` Electron session through its local SOCKS5
port. It never adopts an already-running proxy.

## Release layout

Keep the Windows executable at `bin/tor/tor.exe`.

Before creating a macOS release, add the matching **official Tor Expert Bundle**
executables at these exact paths:

* `bin/tor/darwin-arm64/tor` for Apple Silicon
* `bin/tor/darwin-x64/tor` for Intel Macs

The macOS files must have executable permission before packaging. Verify each
download's published Tor Project signature/checksum before committing or
shipping it. The project deliberately does not download a Tor binary during
application startup or installation.

Runtime state is written to the operating system's per-user application-data
directory, never into this folder or the installed application bundle.
