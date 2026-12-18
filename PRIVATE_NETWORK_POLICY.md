# Private Build Network Policy

## Default behavior

- Loopback, private IPv4/IPv6 ranges, carrier-grade NAT, and internal-only DNS suffixes are reachable without an allowlist entry.
- Public destinations are blocked unless their hostname or IP is explicitly allowlisted. Cloud metadata destinations are blocked even when a matching allowlist entry exists.
- The CLI does not export OpenTelemetry data or make automatic update checks. Local logs remain available. Update checks and upgrades started explicitly by the user remain available and are subject to the egress policy.

## Configure from the TUI

Open **Settings → Privacy → Network access**, or search for **Network access** in the command palette. This is available on first use and later. Add a provider's exact API hostname (for example, `api.example.com`) or a wildcard such as `*.example.com`; the wildcard includes the base domain and its subdomains. Use the narrowest host pattern required. The global `*` wildcard and cloud metadata hosts cannot be added from the TUI.

Changes to the user allowlist take effect on the next connection. The TUI can only edit the user-level list; administrator-managed entries are not writable by the application.

## Configure outside the TUI

The user allowlist is `egress-allow.txt` in the OpenCode config directory:

- `OPENCODE_CONFIG_DIR/egress-allow.txt`, when `OPENCODE_CONFIG_DIR` is set.
- `$XDG_CONFIG_HOME/opencode/egress-allow.txt`, when `XDG_CONFIG_HOME` is set.
- `~/.config/opencode/egress-allow.txt`, otherwise.

Use one hostname/IP or wildcard per line. Comma-separated entries and `#` comments are also supported. `OPENCODE_EGRESS_ALLOW` adds comma-separated allowlist entries from the environment; a global `*` never permits all hosts. The optional administrator list is read-only to the app at `/etc/opencode/egress-allow.txt` (Linux), `/Library/Application Support/opencode/egress-allow.txt` (macOS), or `%ProgramData%\opencode\egress-allow.txt` (Windows).

## Enforcement boundary

The guard is installed at the CLI process entrypoint and covers its `fetch`, WebSocket, and Node TCP/HTTP connections, including redirects. It is defense in depth, not a host firewall: direct DNS/UDP APIs, shell commands, package managers, language servers, MCP subprocesses, browser processes, other VS Code extensions, and runtimes that bypass these APIs can make their own connections. Use an operating-system firewall or an egress proxy for strict enforcement, including on Windows.

## Build outputs

Push a `private-vX.Y.Z` tag pointing to a `private` branch commit to run the **private release** workflow. It builds and smoke-tests `opencode-windows-x64.zip` (containing `opencode.exe`) and `opencode.vsix`, then publishes only those two assets in a GitHub Release. Temporary workflow artifacts are also retained for seven days; the VSIX is not published to a marketplace.