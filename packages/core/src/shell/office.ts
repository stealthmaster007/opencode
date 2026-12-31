import * as Office from "@opencode/util/office"
import type { ShellScan } from "./scan.js"

// Inspect every stage, including nested commands found by the shell scanner.
// A script's runtime behaviour still depends on the host's network controls.
const installers: Record<string, RegExp> = {
  npm: /^(i|in|ins|inst|insta|instal|install|install-test|ci|add|update|up|rebuild|exec|init|create|publish|view|info|audit|search|login|ping|outdated|pack)$/,
  yarn: /^(install|add|up|upgrade|dlx|create|import|npm|info|publish)$/,
  pnpm: /^(install|i|add|up|update|dlx|create|fetch|publish|audit|import|view)$/,
  bun: /^(install|i|add|update|create|x|publish|upgrade|outdated)$/,
  pip: /^(install|download|wheel|index)$/,
  pipx: /^(install|inject|upgrade|run)$/,
  uv: /^(add|sync|install|lock|fetch|upgrade|publish|export)$/,
  poetry: /^(install|add|sync|update|lock|publish)$/,
  conda: /^(install|create|update|search)$/,
  cargo: /^(install|add|fetch|update|publish|search|login)$/,
  go: /^(install|get|download|tidy)$/,
  dotnet: /^(restore|add|install|update|push)$/,
  docker: /^(pull|push|login|buildx|search)$/,
  git: /^(clone|fetch|pull|push|ls-remote|send-email|request-pull)$/,
  gitremote: /^(update|show)$/,
  "git-lfs": /^(fetch|pull|push|clone)$/,
  "git-submodule": /^(add|update|foreach)$/,
}

const packages =
  /^(apt|apt-get|brew|choco|scoop|winget|dnf|yum|pacman|gem|bundle|composer|nuget|pipenv|conda|deno|podman|helm)$/
const transfer =
  /^(curl|wget|wget2|http|https|httpie|ssh|scp|sftp|ftp|rsync|telnet|nc|ncat|netcat|ping|traceroute|tracert|nslookup|dig|gh|glab|aws|az|gcloud|kubectl|npx|bunx|uvx|iwr|irm|invoke-webrequest|invoke-restmethod|start-bitstransfer|test-netconnection|resolve-dnsname|new-pssession|enter-pssession)$/
const packageCmdlet =
  /^(install|update|save|find|publish)-(module|package|script|packageprovider|psresource|windowsfeature)$/

function executable(word: string) {
  return word
    .toLowerCase()
    .split(/[\\/]/)
    .at(-1)!
    .replace(/\.(exe|cmd|bat|ps1)$/, "")
}

function operation(words: string[]) {
  const args = words.map((word) => word.toLowerCase())
  let tool = executable(args.shift() ?? "")
  while (/^(sudo|env|command|exec|nohup|corepack|time|call|nice)$/.test(tool)) {
    while (args[0]?.startsWith("-") || /^\w+=/.test(args[0] ?? "")) args.shift()
    if (!args.length) return tool === "env" ? "deny" : undefined
    tool = executable(args.shift()!)
  }
  if (args.length === 1 && ["--version", "--help"].includes(args[0]!)) return
  if ((tool === "set" && !args.length) || (tool === "export" && (!args.length || args.includes("-p")))) return "deny"
  if (/^(printenv|cmdkey|vault|get-credential|get-secret|get-storedcredential|ssh-add)$/.test(tool)) return "deny"
  if (/^(get-childitem|gci|dir|ls|get-item|gi)$/.test(tool) && args.some((arg) => /^env:[\\/]*\*?$/.test(arg)))
    return "deny"

  if (tool === "gh" && args.includes("auth") && args.includes("token")) return "deny"
  if (tool === "git" && args.includes("config") && args.some((arg) => ["--list", "-l"].includes(arg))) return "deny"
  if (transfer.test(tool) || packageCmdlet.test(tool)) return "ask"
  if (
    packages.test(tool) &&
    (!args.length || args.some((arg) => /^(install|i|add|restore|update|upgrade|pull|push|require|sync|-s)$/.test(arg)))
  )
    return "ask"
  if (
    /^(mvnw?|gradlew?)$/.test(tool) &&
    args.some((arg) => /^(dependency:resolve|dependencies|install|deploy|publish)$/.test(arg))
  )
    return "ask"
  if (/^(python[\d.]*|py)$/.test(tool) && args.includes("-m")) {
    tool = args[args.indexOf("-m") + 1] ?? ""
    if (tool === "ensurepip") return "ask"
  }
  if (/^pip[\d.]+$/.test(tool)) tool = "pip"
  if (["bun", "yarn", "pnpm"].includes(tool) && !args.length) return "ask"
  if (tool === "git") {
    // A path or commit message named "push" is not a Git subcommand.
    while (args[0]?.startsWith("-")) {
      const flag = args.shift()
      if (flag === "-c" || flag === "--git-dir" || flag === "--work-tree" || flag === "--namespace") args.shift()
    }
    const verb = args.shift() ?? ""
    if (/^credential(-|$)/.test(verb) || (verb === "config" && args.some((arg) => /credential|extraheader/.test(arg))))
      return "deny"
    if (installers.git.test(verb)) return "ask"
    if (verb === "submodule") tool = "git-submodule"
    else if (verb === "lfs") tool = "git-lfs"
    else if (verb === "remote") tool = "gitremote"
    else return
  }
  if (["npm", "pnpm", "bun", "yarn"].includes(tool) && ["run", "run-script", "test"].includes(args[0] ?? "")) return
  if (Object.hasOwn(installers, tool) && args.some((arg) => installers[tool]!.test(arg))) return "ask"
}

export function classify(command: string, scanned: ShellScan.Result) {
  if (Office.sensitivePath(command)) return "deny"
  if (/\$(?:env:|\{)?(?:password|token|secret)\b/i.test(command)) return "deny"
  for (const [name] of command.matchAll(/[a-z_][a-z0-9_]*/gi)) {
    if (Office.isTokenVariable(name) && (name.includes("_") || Office.isConfiguredKey(name))) return "deny"
  }
  // Include literal destinations in scripts and redirects. Local HTTP diagnostics
  // don't require network approval unless another stage contacts an external host.
  const urls: string[] = command.match(/(?:https?|wss?|s?ftp|ssh|git):\/\/[^\s"'<>|;)]+/gi) ?? []
  const local =
    urls.length > 0 &&
    urls.every((raw) => {
      const url = URL.parse(raw)
      return url && /^https?:$/.test(url.protocol) && Office.local(url.hostname)
    })
  let ask = (urls.length > 0 && !local) || /(?:^|[\s"'])\\\\[^\\]/.test(command)
  if (
    /\b(?:requests|httpx|urllib\.request|webclient|httpclient)\.(?:get|post|put|delete|request|urlopen|downloadstring)\s*\(/i.test(
      command,
    ) &&
    !local
  )
    ask = true
  const stages = scanned.kind === "scanned" ? scanned.commands : []
  for (const stage of stages) {
    const result = operation(stage.words)
    if (result === "deny" || stage.words.some(Office.sensitivePath)) return "deny"
    if (result === "ask") {
      const simpleLocal =
        local &&
        stage.words.length === 2 &&
        /^(curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod)$/.test(executable(stage.words[0]!)) &&
        urls.includes(stage.words[1]!)
      if (!simpleLocal) ask = true
    }
  }
  if (scanned.kind === "opaque" || /\b(?:bash|sh|cmd|pwsh|powershell|iex|invoke-expression)\b|[{}]/i.test(command)) {
    for (const part of command.split(/[;&|{}()"'\n]/)) {
      const result = operation(part.trim().split(/\s+/))
      if (result === "deny") return "deny"
      if (result === "ask") ask = true
    }
  }
  return ask ? "ask" : undefined
}
