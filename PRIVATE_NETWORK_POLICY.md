# Private Build Network Policy

## Default behavior

- For the OpenCode CLI process, loopback, private IPv4/IPv6 ranges, carrier-grade NAT, and internal-only DNS suffixes are reachable without an allowlist entry.
- Public destinations from the CLI are blocked unless their hostname or IP is explicitly allowlisted. Known cloud metadata hosts and literal metadata IPs are blocked even when allowlisted.
- Shell commands, MCP servers, and browsers they launch use their normal network access and are not restricted by the CLI allowlist.
- The CLI does not export OpenTelemetry data, make automatic update checks, or run upstream update/upgrade checks against `opencode.ai`. Local logs remain available.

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

The guard is installed at the CLI process entrypoint and covers its `fetch`, WebSocket, and Node TCP/HTTP connections, including redirects. Local shell commands inherit the host's proxy settings unchanged and are not routed through the CLI allowlist proxy. MCP startup and environment are unchanged, and the desktop-owned browser plugin follows its own separate policy.

The allowlist controls OpenCode's own network requests only. Child-process network traffic is outside the in-process guard; this build does not install an OS firewall or sandbox, so shell commands and browsers they launch can access the network according to the host's normal policy.

## Build outputs

Push a `private-vX.Y.Z` tag pointing to a `private` branch commit to run the **private release** workflow. It runs the focused private-branch tests, builds and smoke-tests the standalone `opencode-windows-x64.exe`, packages it as `opencode-windows-x64.zip`, generates `SHA256SUMS.txt`, and publishes both assets on the GitHub Release. The same files are also retained as a temporary workflow artifact for seven days. The VS Code extension is not included.