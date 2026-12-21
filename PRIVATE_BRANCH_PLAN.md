# Private branch plan and commit review

The office CLI sends chat traffic only to the configured company HTTPS Chat Completions endpoint with bearer authentication. Interactive `/connect` also allows authenticated model discovery at the company gateway. Preserve local coding tools and allow development commands with appropriate user approval. See [setup and network boundaries](PRIVATE_NETWORK_POLICY.md).

## Review of the 15 private commits through 1b1e9426e8

The fork's `origin/dev` tip at review time was `172dc9809f`. The original private branch has no missing commits from that tip. This comparison covers the fork, without making a claim about the latest upstream release. The office changes in the working tree follow the commits below.

| Commit | Assessment against office use |
| --- | --- |
| `df31fce448` | Introduces the process guard and removes the CLI telemetry endpoint. The broad private-network exceptions and editable allowlists were insufficient for one endpoint. The CLI now selects a stricter policy. |
| `07cc350a95` | User-managed public destinations conflict with the office goal. The network view now shows the configured endpoint and model without edit controls. |
| `e8612c7eed` | Removes scheduled updater polling. Keep. |
| `1f60e494b8` | Original branch plan. This review replaces the earlier open allowlist requirements. |
| `6503dee71f` | Initial CI included VS Code packaging. A later commit removed that output. Build activity is separate from runtime connections. |
| `22bf40dc03` | Adds optional request-rate configuration. Useful for company quotas, independent of network isolation. |
| `ad468d74dc` | Applies request pacing to model calls. Keep. |
| `2dfb0c7371` | Documents generic request pacing. The office CLI takes its limit from `OPENCODE_COMPANY_RPM`. |
| `96507fadd4` | Publishes tagged artifacts. Distribution only. Protect release tags in the repository. |
| `9f82567ac4` | Documents release behavior. No runtime change. |
| `b94f39d6b0` | Limits release output to the Windows x64 TUI. Keep. |
| `2ed92b7d22` | Aligns release documentation with Windows-only packaging. |
| `bde5ce879c` | Removes forced shell proxying. Useful for approved development commands. Subprocesses retain independent networking, so the office policy adds user decisions. |
| `4563c84a1f` | Packages the executable and computes checksums. Distribution only. |
| `1b1e9426e8` | Hardens redirects, proxy behavior, pacing, updates and CI. The office layer refuses remote redirects, replaces the editable network dialog and removes unreachable updater implementation code that broke CLI type checking. |

## Maintenance and verification

Keep `dev` tracking upstream and the office behavior on `private`. Resolve the upstream remote explicitly. Fetch and merge upstream `dev` into local `dev`, then merge local `dev` into `private`. Preserve the privacy changes, source tree and Windows TUI workflow. Avoid merging the older no-telemetry fork wholesale.

1. Run the package-specific checks in `.github/workflows/private-release.yml`. Generic egress tests exercise the reusable allowlist. Office tests cover the stricter production entrypoint and managed permission decisions.
2. Exercise chat against a controlled HTTPS gateway. Include a project with a conflicting provider and a remote Git reference. Check that only the expected authenticated chat requests reach the test proxy and that redirects fail.
3. Verify routine local commands, refusal of unapproved installs and successful execution after approval in an interactive Windows session. Check installed language servers, formatters and Git helpers separately.
4. Before distribution run the Windows workflow, check the version and single-model smoke tests, and validate the ZIP and checksums. A `private-vX.Y.Z` tag publishes `opencode-windows-x64.zip` and `SHA256SUMS.txt`. Do not push or publish without explicit authorization.
