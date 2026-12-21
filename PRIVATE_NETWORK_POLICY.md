# Using the Windows TUI with a company gateway

The private CLI uses one OpenAI-compatible **Chat Completions** endpoint. Obtain the base URL and the exact tool-capable model ID from your company. The server must accept an HTTPS POST with a bearer key and support streaming. Include the API prefix such as `/v1` in the base URL. OpenCode appends `/chat/completions`.

## Connect in the TUI

1. Start the executable and type `/connect`. Enter the trusted company HTTPS base URL, for example `https://gateway.example.com/v1`.
2. Paste the access token without the `Bearer` prefix. The input is masked. Press Enter to request the available models from that gateway. Press Ctrl+G instead to enter a model ID without requesting the list.
3. Choose the model or enter its exact ID manually if the gateway does not list models. Selecting a model restarts the local server and can interrupt active tasks. Finish those tasks first.
4. The endpoint, model and token are saved together in the operating system credential store. If secure storage is unavailable, a warning appears and the settings apply only to the current session. A previous stored connection may return next time.

Run `/connect` again to replace a saved connection. A new endpoint always requires a new token entry. Do not put credentials in slash-command arguments or URLs. A complete environment configuration takes precedence. Remove the environment settings and restart to switch to interactive setup.

## Optional PowerShell configuration

Replace the example URL and model. Run from the folder containing the executable or use its full path. Use a trusted terminal and keep credentials out of the repository, command history and configuration files.

```powershell
$env:OPENCODE_COMPANY_BASE_URL = "https://gateway.example.test/v1"
$env:OPENCODE_COMPANY_MODEL = "your-company-model"
$secret = Read-Host "Company API key" -AsSecureString
try {
    $env:OPENCODE_COMPANY_API_KEY = [System.Net.NetworkCredential]::new("", $secret).Password
    .\opencode-windows-x64.exe
} finally {
    Remove-Item Env:OPENCODE_COMPANY_API_KEY -ErrorAction SilentlyContinue
    $secret.Dispose()
}
```

Optionally set `$env:OPENCODE_COMPANY_RPM = "30"` to limit model requests per minute in this process.

The key is present in process memory and the launch environment. Use your company's approved secret manager where available. The shell tool filters the key variable out of its command environment. The key is never needed in chat. Restart the CLI to apply changed environment settings. Without a configured endpoint there is no model fallback. Use **Settings → Privacy → Network access** to view the endpoint and model.

## Network behavior

- The private CLI starts its own local server. Loopback traffic and local sockets are allowed. External OpenCode servers are disabled.
- During interactive setup only, a single authenticated GET to the entered base URL plus `/models` is allowed per submission. Redirects are refused. The guarded chat fetch path checks the exact configured URL, method and bearer credential, requires certificate verification and refuses redirects. Configure a trusted corporate CA if needed. The former host allowlist files and `OPENCODE_EGRESS_ALLOW` cannot expand office access.
- Other providers, external web tools, sharing, pairing, MCP and external plugins are disabled. Built-in tools, local skills, agents, commands, project settings, editing and local references remain available. Set custom agents to use the company model or inherit the default.
- Upstream upgrades, telemetry export, model catalog refresh, plugin package installation, remote Git reference materialization and ripgrep downloads are disabled. Use the bundled ripgrep or install it locally. Obtain application updates through a trusted distribution channel.
- The model receives prompts, selected project context, file content and tool results needed for the conversation. Confirm your company gateway's own retention and forwarding policies separately.

## Shell commands and trust boundary

The model proposes commands. OpenCode applies local permission rules. Exact routine commands such as `pwd`, `ls -la`, `git status` and `git diff` need no additional office approval. Existing stricter rules can still apply. Other shell tool commands require a fresh decision, including package installs, clones, scripts, pipelines and builds. Unattended execution fails when approval is required.

Approved commands can download packages, run installation scripts and transmit data using the computer's normal network access. Review the entire command and the repository before approving it. Local developer tools, Git helpers, formatters, language servers and other subprocesses can have their own networking. Only work in trusted projects. This application policy cannot guarantee machine-wide isolation. Enforce any mandatory destination limits through company network controls.

## Verification

Run `opencode-windows-x64.exe models` with the same environment. Expect only `company/your-company-model`. Verify a non-sensitive chat and check the corporate proxy logs before using confidential data. Check that rejecting an install prevents execution. The release workflow tests model listing with placeholder settings and never needs a real key.
