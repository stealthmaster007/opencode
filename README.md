# OpenCode Private for Windows x64

The `private` branch connects the terminal app to one company-provided, OpenAI-compatible HTTPS gateway. Use the Windows ZIP below. The upstream installation commands install a different build.

[Download v2.6.9](https://github.com/stealthmaster007/opencode/releases/download/private-v2.6.9/opencode-windows-x64.zip) · [SHA256SUMS.txt](https://github.com/stealthmaster007/opencode/releases/download/private-v2.6.9/SHA256SUMS.txt) · [All releases](https://github.com/stealthmaster007/opencode/releases)

[Install](#install-or-upgrade) · [Connect](#connect-with-llm_api_key) · [Settings](#where-settings-come-from) · [Models](#choose-the-default-model) · [RPM](#change-requests-per-minute) · [Permissions](#what-needs-approval) · [Troubleshooting](#troubleshooting)

## Install or upgrade

1. Close the previous Windows TUI. Download the ZIP and `SHA256SUMS.txt` from the **same release**.
2. Open PowerShell in the download directory. This checks the archive, extracts it into a new folder, checks the executable and displays the installed version.

   ```powershell
   & {
       $ErrorActionPreference = 'Stop'
       $zip = 'opencode-windows-x64.zip'
       $bin = 'opencode-windows-x64.exe'
       $folder = Join-Path $env:LOCALAPPDATA 'OpenCodePrivate\2.6.9'
       $checksums = Get-Content -LiteralPath '.\SHA256SUMS.txt'
       function Assert-ReleaseHash($path) {
           $name = Split-Path -Leaf $path
           $hash = (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash
           if ($checksums -notcontains "$hash  $name") { throw "Checksum mismatch for $name" }
       }
       Assert-ReleaseHash $zip
       if (Test-Path -LiteralPath $folder) { throw 'Choose an empty destination first.' }
       Expand-Archive -LiteralPath $zip -DestinationPath $folder
       $exe = Join-Path $folder $bin
       Assert-ReleaseHash $exe
       & $exe --version
   }
   ```

3. Expect `2.6.9`. For a normal upgrade, keep your existing profile. For a **clean install** with separate sessions and settings, follow [Clean Windows install with rollback](PRIVATE_NETWORK_POLICY.md#clean-windows-install-with-rollback) instead. A new profile still shares Windows Credential Manager and inherits environment settings. Leave IT-managed files in place.

## Connect with `LLM_API_KEY`

Open PowerShell in a trusted project directory. The examples use `LLM_API_KEY` as the name of an existing environment variable. Substitute the name your company provides. Check that it is present without displaying its value.

```powershell
-not [string]::IsNullOrWhiteSpace($env:LLM_API_KEY)
```

If the result is `False`, use your approved credential setup and open a new PowerShell window. If it is `True`, launch the installed executable from that window.

```powershell
$exe = Join-Path $env:LOCALAPPDATA 'OpenCodePrivate\2.6.9\opencode-windows-x64.exe'
& $exe
```

1. Type **`/connect`**. Enter the company HTTPS base URL including the API prefix, for example `https://gateway.example.test/api/v1`. Replace this example with the approved URL. OpenCode appends the route itself.
2. **Verify the hostname and path.** Press **Ctrl+E** at the token prompt, then **Ctrl+U** to clear the prefilled name. Type just **`LLM_API_KEY`**. The `$env:` prefix belongs only in PowerShell. If you prefer masked token entry, stay in the original prompt and omit the `Bearer` prefix.
3. Press **Enter** to request the model list. To skip discovery and enter the exact ID manually, use **Ctrl+G** instead.
4. Select your model. This saves the connection and restarts the local server, so finish active tasks first. Check **Settings → Privacy → Network access** for the active gateway and model.

In variable mode, the credential store saves the variable name. OpenCode reads its value at launch. In masked entry mode, the credential store saves the token itself. If secure storage fails, the new connection lasts only for this session and the old saved connection may return next time.

## Where settings come from

**You do not need to recreate `opencode.jsonc`.** The private CLI ignores its `providers` and `model` sections, including any rate limit under `custom-openai-compatible`. Other supported local settings can still apply. The CLI builds the active `company` provider at startup.

| Setting | Interactive setup | Environment-managed setup |
| --- | --- | --- |
| Gateway | URL entered in `/connect` | `OPENCODE_COMPANY_BASE_URL` |
| Credential | Variable name or masked token | `OPENCODE_COMPANY_API_KEY` |
| Default model | Single model selected in `/connect` | `OPENCODE_COMPANY_MODEL` |
| Requests per minute | `OPENCODE_COMPANY_RPM`, default 30 | Same |
| Context window | Saved discovery result, then built-in defaults | `OPENCODE_COMPANY_CONTEXT`, then built-in defaults |

**Precedence matters.** Setting either the company URL or model activates managed setup. Supply the URL, model and API key together. A partial configuration can prevent startup. With all three present, the environment takes precedence over the saved connection and disables interactive changes. Setting just the RPM leaves interactive setup available. See [managed PowerShell setup](PRIVATE_NETWORK_POLICY.md#optional-powershell-configuration).

## Choose the default model

Run `/connect` and select the model you want. The private CLI makes that model the **only active model**. It restores the saved selection next time. To switch from Inkling to Qwen, run `/connect` again and choose Qwen. For a managed installation, change the managed model ID and restart, following your IT policy.

Discovery reads the context window from the gateway's authenticated `GET /models` response. It uses no extra probes. Run `/connect` again with **Enter** to refresh saved metadata. If the gateway returns only IDs or you skip discovery, the following defaults apply to these exact IDs.

| Model ID | Context tokens | Catalog output limit |
| --- | ---: | ---: |
| `thinkingmachines/Inkling-2-Small` | 1,048,576 | 65,536 |
| `Qwen/Qwen3.8-Flash-Next` | 262,144 | 262,144 |

The sidebar shows the exact window after a response with usage data. For example, **7% of 1,048,576 used** means the session has consumed about 7% of a 1M window. Discovery changes only the context value. Remaining space, the client's 256,000-token request cap and gateway limits can reduce output. Setting a larger local value cannot increase server capacity.

## Change requests per minute

The default is **30 RPM per process**. To set 20 RPM, close OpenCode and run these commands in one PowerShell window. The saved gateway and model remain selected.

```powershell
$env:OPENCODE_COMPANY_RPM = '20'
& "$env:LOCALAPPDATA\OpenCodePrivate\2.6.9\opencode-windows-x64.exe"
```

Use a positive whole number. The assignment lasts for the current shell and its children. For a persistent user setting, if permitted, run `[Environment]::SetEnvironmentVariable('OPENCODE_COMPANY_RPM', '20', 'User')` and reopen your terminal. To remove that user override, use `$null` in place of `'20'` and reopen the terminal. Separate processes have separate counters. The gateway can enforce a lower shared quota.

## What needs approval

Version 2.6.9 removes the private branch's exact command allowlist. The table describes the default Build agent. Explicit agent, session or organization rules can still require approval or deny an action.

| Behavior | Examples |
| --- | --- |
| Standard OpenCode permissions | Folder listings including hidden folders, PowerShell pipelines, project reads and edits, local Git operations, scripts, builds and tests |
| Fresh approval for recognized installs | `npm ci`, `pip install`, `bun add`, `Install-Module` |
| Fresh approval for recognized external network operations | `git fetch`, `git push`, external `curl` and `Invoke-RestMethod` requests |
| Block recognized credential access | Direct reads of `.env`, `service-prod.json`, `auth.json`, private keys and protected token variables |

**Local changes can be destructive.** File deletion or a Git reset may run without a prompt. Keep backups and review changes. Commands that need approval fail if no one is present to approve them.

The private CLI restricts remote model calls to the configured HTTPS gateway and turns off sharing, external plugins, MCP and web tools. Prompts, relevant files and tool results can be sent to that gateway. The shell scanner checks command text. It cannot see every file read or network request inside a program, script or alias. Keep company network and endpoint controls in place. See the [network policy](PRIVATE_NETWORK_POLICY.md#network-behavior).

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Old approval prompts persist | Run the installed executable by full path with `--version`. Check for an older copy with `Get-Command opencode -All`. |
| The token is missing after rotation | Open a fresh terminal, repeat the presence check and launch from that same window. Never print the token. |
| The selected model keeps reverting | Check for managed settings or a secure-storage warning. Run `& $exe models` to list the active model after setting `$exe` as shown above. |
| Model listing is unavailable | Check the HTTPS prefix, certificate and permissions. Use **Ctrl+G** if your gateway supports chat without model listing. |
| The context size is missing | Reconnect using **Enter**. Check the exact model ID and [supported metadata fields](PRIVATE_NETWORK_POLICY.md#context-window-discovery). |
| Local API diagnostics are needed | Use `& $exe api get /api/info`. Keep credential files and tokens out of support transcripts. |

---

<details>
<summary>Upstream OpenCode documentation and installation instructions</summary>

<p align="center">
  <a href="https://opencode.ai">
    <picture>
      <source srcset=".github/assets/logo-ornate-dark.svg" media="(prefers-color-scheme: dark)">
      <source srcset=".github/assets/logo-ornate-light.svg" media="(prefers-color-scheme: light)">
      <img src=".github/assets/logo-ornate-light.svg" alt="OpenCode logo">
    </picture>
  </a>
</p>
<p align="center">The open source AI coding agent.</p>
<p align="center">
  <a href="https://opencode.ai/discord"><img alt="Discord" src="https://img.shields.io/discord/1391832426048651334?style=flat-square&label=discord" /></a>
  <a href="https://www.npmjs.com/package/@opencode/cli"><img alt="npm" src="https://img.shields.io/npm/v/@opencode/cli?style=flat-square" /></a>
  <a href="https://github.com/anomalyco/opencode/actions/workflows/release.yml"><img alt="Build status" src="https://img.shields.io/github/actions/workflow/status/anomalyco/opencode/release.yml?style=flat-square&branch=dev" /></a>
</p>

<p align="center">
  <a href="README.md">English</a> |
  <a href="README.zh.md">简体中文</a> |
  <a href="README.zht.md">繁體中文</a> |
  <a href="README.ko.md">한국어</a> |
  <a href="README.de.md">Deutsch</a> |
  <a href="README.es.md">Español</a> |
  <a href="README.fr.md">Français</a> |
  <a href="README.it.md">Italiano</a> |
  <a href="README.da.md">Dansk</a> |
  <a href="README.ja.md">日本語</a> |
  <a href="README.pl.md">Polski</a> |
  <a href="README.ru.md">Русский</a> |
  <a href="README.bs.md">Bosanski</a> |
  <a href="README.ar.md">العربية</a> |
  <a href="README.no.md">Norsk</a> |
  <a href="README.br.md">Português (Brasil)</a> |
  <a href="README.th.md">ไทย</a> |
  <a href="README.tr.md">Türkçe</a> |
  <a href="README.uk.md">Українська</a> |
  <a href="README.bn.md">বাংলা</a> |
  <a href="README.gr.md">Ελληνικά</a> |
  <a href="README.vi.md">Tiếng Việt</a>
</p>

[![OpenCode Terminal UI](services/site/public/v1/docs/assets/lander/screenshot.png)](https://opencode.ai)

---

### Installation

```bash
# YOLO
curl -fsSL https://opencode.ai/v2/install | bash

# Package managers
npm i -g @opencode/cli@latest      # or bun/pnpm/yarn
brew install anomalyco/tap/opencode-v2 # macOS and Linux (recommended, always up to date)
brew install opencode              # macOS and Linux (official brew formula, updated less)
sudo pacman -S opencode            # Arch Linux (Stable)
paru -S opencode-beta              # Arch Linux (Latest from AUR)
mise use -g opencode               # Any OS
nix run github:anomalyco/opencode  # Nix
```

> [!TIP]
> Remove versions older than 0.1.x before installing.

### Desktop App (BETA)

OpenCode is also available as a desktop application. Download it from [opencode.ai/download](https://opencode.ai/download).

| Platform              | Download                           |
| --------------------- | ---------------------------------- |
| macOS (Apple Silicon) | `opencode-desktop-mac-arm64.dmg`   |
| macOS (Intel)         | `opencode-desktop-mac-x64.dmg`     |
| Windows               | `opencode-desktop-win-x64.exe`     |
| Linux                 | `.deb`, `.rpm`, or `.AppImage`     |

```bash
# macOS (Homebrew)
brew install --cask opencode-desktop
```

To build OpenCode (Rune) from source or try `dev` desktop builds, see [`packages/desktop`](./packages/desktop).

#### Installation Directory

The install script installs OpenCode to `$HOME/.opencode/bin`.

### Agents

OpenCode includes two built-in agents you can switch between with the `Tab` key.

- **build** - Default, full-access agent for development work
- **plan** - Read-only agent for analysis and code exploration
  - Denies file edits by default
  - Asks permission before running bash commands
  - Ideal for exploring unfamiliar codebases or planning changes

Also included is a **general** subagent for complex searches and multistep tasks.
This is used internally and can be invoked using `@general` in messages.

Learn more about [agents](https://opencode.ai/docs/agents).

### Documentation

For more info on how to configure OpenCode, [**head over to our docs**](https://opencode.ai/docs).

### Contributing

If you're interested in contributing to OpenCode, please read our [contributing docs](./CONTRIBUTING.md) before submitting a pull request.

### Building on OpenCode

If you are working on a project that's related to OpenCode and is using "opencode" as part of its name, for example "opencode-dashboard" or "opencode-mobile", please add a note to your README to clarify that it is not built by the OpenCode team and is not affiliated with us in any way.

---

**Join our community** [Discord](https://discord.gg/opencode) | [X.com](https://x.com/opencode)

</details>
