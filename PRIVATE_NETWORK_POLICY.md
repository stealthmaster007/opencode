# Using the Windows TUI with a company gateway

The private CLI uses one OpenAI-compatible **Chat Completions** endpoint. Obtain the base URL and the exact tool-capable model ID from your company. The server must accept an HTTPS POST with a bearer key and support streaming. Include the API prefix such as `/v1` in the base URL. OpenCode appends `/chat/completions`.

## Connect in the TUI

1. Start the executable and type `/connect`. Enter the trusted company HTTPS base URL, for example `https://gateway.example.com/v1`.
2. Press **Ctrl+E** at the token prompt to use the environment variable `DELTA_LLM_API_KEY`. Verify the displayed gateway URL before pressing Enter. Use Ctrl+U to clear the name and type another variable name without a shell prefix. Alternatively, stay in masked mode and paste your token without the `Bearer` prefix. Press Enter to request the available models from that gateway. Press Ctrl+G instead to enter a model ID without requesting the list.
3. The picker shows the context window beside each model when the gateway reports one. Choose the model or enter its exact ID manually if the gateway does not list models. Selecting a model restarts the local server and can interrupt active tasks. Finish those tasks first.
4. The operating system credential store saves the endpoint, model, discovered context window (if available) and either the variable name or the pasted token. In variable mode the token value is never written to that store. If secure storage is unavailable, a warning appears and the settings apply only to the current session. A previous stored connection may return next time.

Run `/connect` again to replace a saved connection. A new endpoint requires choosing a credential again. Do not put credentials in slash-command arguments or URLs. A complete environment configuration takes precedence. Remove the environment settings and restart to switch to interactive setup.

### Environment variable access

Launch OpenCode from a shell that already has the variable. On Windows, check availability without displaying the value using `-not [string]::IsNullOrWhiteSpace($env:DELTA_LLM_API_KEY)`. Restart OpenCode from an updated shell after rotating the token. If a saved variable is missing or empty, the connection remains inactive. Run `/connect` again after correcting the environment. The token is still present in process memory. OpenCode filters `DELTA_LLM_API_KEY` from session and shell environments and configuration substitution from startup. Other variable names receive those protections once selected.

### Context window discovery

On interactive setup, OpenCode reads context metadata from the same authenticated `GET /models` response. It accepts positive integer values in `context_length`, `context_window`, `max_context_length`, `max_model_len`, `limit.context` or `model_info.context_window`. If several deployments share an ID, OpenCode uses the smallest reported window. The selected window takes precedence over the local context default and leaves output limits unchanged.

No extra probes are sent. Gateways may return only model IDs. If no valid window is reported or you skip discovery with Ctrl+G, OpenCode uses the built-in limits below for recognized IDs and the normal defaults for other models. Reconnect through `/connect` and press Enter after the token to refresh a saved connection. Saved connections do not query the gateway on startup.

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

The company provider defaults to 30 model requests per minute per process. Set `$env:OPENCODE_COMPANY_RPM` to a positive integer before launch to override it.

The key is present in process memory and the launch environment. Use your company's approved secret manager where available. The shell tool filters the key variable out of its command environment. The key is never needed in chat. Restart the CLI to apply changed environment settings. Without a configured endpoint there is no model fallback. Use **Settings → Privacy → Network access** to view the endpoint and model.

## Network behavior

- The private CLI starts its own local server. Loopback traffic and local sockets are allowed. External OpenCode servers are disabled.
- During interactive setup only, a single authenticated GET to the entered base URL plus `/models` is allowed per submission. Redirects are refused. The guarded chat fetch path checks the exact configured URL, method and bearer credential, requires certificate verification and refuses redirects. Configure a trusted corporate CA if needed. The former host allowlist files and `OPENCODE_EGRESS_ALLOW` cannot expand office access.
- Other providers, external web tools, sharing, pairing, MCP and external plugins are disabled. Built-in tools, local skills, agents, commands, project settings, editing and local references remain available. Set custom agents to use the company model or inherit the default.
- Upstream upgrades, telemetry export, model catalog refresh, plugin package installation, remote Git reference materialization and ripgrep downloads are disabled. Use the bundled ripgrep or install it locally. Obtain application updates through a trusted distribution channel.
- The model receives prompts, selected project context, file content and tool results needed for the conversation. Confirm your company gateway's own retention and forwarding policies separately.

## Shell commands and trust boundary

The private CLI follows the normal OpenCode agent and session permissions for local work. The default Build agent can run directory listings, PowerShell pipelines, local Git commands, scripts, builds, tests and file edits without an additional office prompt. This includes local operations that can delete files or discard work. Use a trusted checkout and keep backups. Stricter user or organization rules still apply.

The office policy adds two kinds of approval requests.

- **Dependency installs** include commands such as `npm ci`, `pip install` and `Install-Module`.
- **External network operations** include commands such as `git fetch`, `git push`, `curl example.org` and `Invoke-RestMethod`.

Recognized operations require a fresh decision, including when found in a pipeline. Unattended requests fail when approval is required. The CLI blocks recognized credential access, including direct reads of `.env`, private keys, `auth.json` and `service-prod.json`. It filters protected token variables from shell environments. The company gateway restrictions remain in effect.

The scanner checks the proposed command text. It cannot reliably detect connections or file reads inside scripts, aliases, build tools or other subprocesses. Those tools use the computer's normal network and filesystem access. Keep company firewall, DLP and operating system protections in place.

## Verification

Run `opencode-windows-x64.exe models` with the same environment. Expect only `company/your-company-model`. Verify a non-sensitive chat and check the corporate proxy logs before using confidential data. Check that rejecting an install prevents execution. The release workflow tests model listing with placeholder settings and never needs a real key.

## Clean Windows install with rollback

Use a private Windows x64 ZIP built from the updated branch. The old v2.6.7 executable does not include these changes. Close the old TUI. Leave company policy files, managed environment settings and credentials intact. If a service credential was exposed in a transcript, have its owner rotate it separately. Replacing the executable does not revoke credentials.

Download `opencode-windows-x64.zip` and `SHA256SUMS.txt` from the same trusted private release. Open a new PowerShell window in the download directory. This installs a separate copy, checks both hashes and leaves PATH unchanged.

```powershell
$ErrorActionPreference = 'Stop'
$install = Join-Path $env:LOCALAPPDATA 'OpenCodePrivate'
$bin = Join-Path $install 'bin'
$archive = 'opencode-windows-x64.zip'
$binary = 'opencode-windows-x64.exe'
$checksums = Get-Content -LiteralPath '.\SHA256SUMS.txt'
function Assert-PrivateFileHash($file) {
    $name = Split-Path -Leaf $file
    $hash = (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash
    if ($checksums -notcontains "$hash  $name") { throw "Checksum mismatch for $name" }
}
Assert-PrivateFileHash $archive
if (Test-Path -LiteralPath $bin) { throw 'Choose a fresh install directory first.' }
Expand-Archive -LiteralPath $archive -DestinationPath $bin
$exe = Join-Path $bin $binary
Assert-PrivateFileHash $exe
& $exe --version
```

For a fresh profile, run the following in the same PowerShell window if your organization permits a separate profile. Skip the XDG assignments if IT manages those paths. These settings apply only to this shell and its children, including tools. They leave your existing OpenCode data, sessions and configuration in place. Explicit configuration overrides, project files and the OS credential store still apply.

```powershell
$profileRoot = Join-Path $install 'profile'
$env:XDG_CONFIG_HOME = Join-Path $profileRoot 'config'
$env:XDG_DATA_HOME = Join-Path $profileRoot 'data'
$env:XDG_STATE_HOME = Join-Path $profileRoot 'state'
$env:XDG_CACHE_HOME = Join-Path $profileRoot 'cache'
& $exe api get /api/info
& $exe
```

Launch from your trusted project directory. On subsequent launches set the same XDG paths and run the same executable by full path. To roll back, close this PowerShell window and launch your previous executable as usual. A connection saved through `/connect` is shared through the operating system credential store.

If prompted, use `/connect` with your company HTTPS base URL, token and exact model ID. With managed settings, check the selected model under Settings → Privacy → Network access. As a fallback, the private catalog declares 1,048,576 context and 65,536 output tokens for `thinkingmachines/Inkling-2-Small`, and 262,144 context and 262,144 output tokens for `Qwen/Qwen3.8-Flash-Next`. Only the selected model is active. Actual output depends on available context and request limits. This supplies local accounting and compaction information. It does not increase the gateway's capacity. After a response with usage data, the sidebar shows the exact window and the prompt footer shows used/total tokens.

The local diagnostic `opencode api get /api/info 2>&1` runs the current private executable directly. To check local inspection behavior, ask the Build agent to list folders with `Get-ChildItem -Directory -Force | Select-Object -ExpandProperty Name`.
