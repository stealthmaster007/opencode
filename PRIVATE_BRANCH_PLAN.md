# Private Branch Plan

## Purpose

Keep this fork on the current upstream `dev` code while carrying a focused privacy policy and building only the requested Windows TUI executable.

## Decisions

- Keep `private` based on `dev`; do not merge the entire `opencode-no-telemetry/main` branch. That branch is substantially older and contains unrelated platform and product changes.
- Preserve the current upstream source tree and features. Limit the release pipeline, rather than deleting desktop, Linux, macOS, or other source code.
- Build one product only: a standalone Windows x64 TUI executable. Do not publish desktop installers, Linux/macOS binaries, or a VS Code extension.
- Disable telemetry export and automatic update checks. Keep local logging and explicitly user-triggered update checks available, subject to the egress policy.
- Allow loopback, private-network, and internal destinations; require public model/provider hosts to be explicitly allowlisted. Keep cloud metadata destinations blocked.
- Let users view and manage their user-level egress allowlist from the interactive TUI, including on first use and after setup; keep the system-level administrator allowlist read-only to the application.
- Treat the application-level egress guard as defense in depth, not a complete host firewall: child processes and other runtimes may bypass it, so strict deployments still need an OS firewall or egress proxy.

## Implementation Sequence

1. Add the process-level egress guard and install it before the CLI loads modules that can open network connections.
2. Add TUI controls to view, add, and remove user-level allowed hosts, accessible on first use and later.
3. Ensure scheduled update checks and built-in telemetry/reporting do not send network traffic in this private build.
4. Add a release workflow that builds and smoke-tests only the Windows x64 TUI executable, then publishes it on `private-v*` tags.
5. Document how to configure allowed hosts and the remaining network boundaries.
6. Run focused egress and CLI checks, TUI configuration checks, validate the workflow structure, and run a Windows TUI smoke test in CI.

## Branch Maintenance

- Keep upstream changes on `dev`; keep private behavior and release configuration on `private`.
- When `dev` advances, fetch and merge `dev` into `private`, resolve conflicts in the small privacy/release surface, and rerun the focused checks above.
- Do not merge `opencode-no-telemetry/main` wholesale. Use it as a reference for privacy behavior when upstream code changes.
- Do not push or publish from this local work unless explicitly requested.

## Verification and Release

- Confirm the egress policy allows local/private destinations and explicitly allowlisted provider hosts, rejects unlisted public hosts and metadata targets, and rechecks redirects.
- Confirm automatic updater/reporting paths are disabled and the CLI still starts and serves local requests.
- Confirm the Windows x64 TUI executable starts and reports its version.
- Push `private-vX.Y.Z` tags from `private` to publish a GitHub release containing only `opencode-windows-x64.exe`. The workflow also stores the executable as a temporary artifact.