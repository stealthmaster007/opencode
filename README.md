# OpenCode Private for Windows x64

The `private` branch connects the terminal app to one company-provided, OpenAI-compatible HTTPS gateway. Use the Windows ZIP below. The upstream installation commands install a different build.

[Download v2.6.9](https://github.com/stealthmaster007/opencode/releases/download/private-v2.6.9/opencode-windows-x64.zip) · [SHA256SUMS.txt](https://github.com/stealthmaster007/opencode/releases/download/private-v2.6.9/SHA256SUMS.txt) · [All releases](https://github.com/stealthmaster007/opencode/releases)

## Install and connect with `LLM_API_KEY`

1. Download the ZIP and checksums from the same release. Compare the ZIP's SHA-256 hash with its entry in `SHA256SUMS.txt` before extracting it into a fresh folder.
2. Open PowerShell in the extracted folder. If your company supplies the token as `LLM_API_KEY`, check that the shell can read it without printing its value.

   ```powershell
   -not [string]::IsNullOrWhiteSpace($env:LLM_API_KEY)
   ```

   If this returns `False`, use your approved credential setup and open a new terminal. When it returns `True`, launch `.\opencode-windows-x64.exe` from that shell.
3. Run `/connect` and enter the company HTTPS base URL, including its API prefix, such as `/v1`. Verify the address before sending credentials.
4. At the token prompt, press **Ctrl+E** for environment variable mode. Press **Ctrl+U** to clear the prefilled name, then type **`LLM_API_KEY`**. Enter only the variable name. Keep the token value out of chat and configuration files.
5. Press **Enter** to list models and select one. If the gateway does not support listing, use **Ctrl+G** at the token prompt to enter the model ID manually.

When secure storage is available, OpenCode saves the variable name with the connection settings and reads the token on launch. After rotating the token, restart from a shell with the updated environment. If IT manages the connection, the managed settings take precedence over `/connect`.

## Context windows and requests

The picker displays context sizes reported by the gateway's `/models` response. Run `/connect` again to refresh saved metadata. If the gateway returns only IDs, these local defaults apply.

| Model | Context tokens | Output token limit |
| --- | ---: | ---: |
| `thinkingmachines/Inkling-2-Small` | 1,048,576 | 65,536 |
| `Qwen/Qwen3.8-Flash-Next` | 262,144 | 262,144 |

Actual output depends on remaining context and request caps. The default is 30 model requests per minute per process. Set `OPENCODE_COMPANY_RPM` before launch to change it.

### Changing the model or request rate

The private CLI ignores the `providers` and `model` sections of `opencode.jsonc`. You do not need to recreate that file. Run `/connect` again to choose the active model. When secure storage is available the same selection loads on the next launch. Managed installations use the [complete environment configuration](PRIVATE_NETWORK_POLICY.md#optional-powershell-configuration) instead.

To change just the request rate for this PowerShell session, restart OpenCode from the same window. This example sets 20 requests per minute while keeping your saved connection.

```powershell
$env:OPENCODE_COMPANY_RPM = "20"
.\opencode-windows-x64.exe
```

## Privacy, permissions and upgrades

The private CLI restricts remote model traffic to the configured gateway and disables sharing, external plugins, MCP and web tools. Local commands, pipelines, edits, scripts and builds use OpenCode's standard permissions. The private policy prompts for recognized dependency installs and external network commands, and blocks recognized credential access. Local file deletion and Git resets can run without prompting. Scripts and subprocesses retain host access. See the [permission guide](PRIVATE_NETWORK_POLICY.md#shell-commands-and-trust-boundary) for examples and limitations.

To upgrade, close the old app, verify the new download and launch the new executable by its full path. For a separate profile that preserves your sessions, follow [Clean Windows install with rollback](PRIVATE_NETWORK_POLICY.md#clean-windows-install-with-rollback). See the [company gateway guide](PRIVATE_NETWORK_POLICY.md) for authentication, discovery and network troubleshooting.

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
