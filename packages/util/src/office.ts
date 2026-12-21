// Installed by the private CLI entrypoint before any service or TUI is initialized.
// Keep the key out of the configuration document, UI, URLs and diagnostics.
export const keyName = "OPENCODE_COMPANY_API_KEY"
export type Endpoint = { baseURL: string; model: string; requestsPerMinute?: number }
let active = false
let endpoint: Endpoint | undefined

export function enabled() {
  return active
}

export function current() {
  return endpoint
}

export function initialize() {
  active = true
  endpoint = undefined
  const raw = process.env.OPENCODE_COMPANY_BASE_URL?.trim()
  const model = process.env.OPENCODE_COMPANY_MODEL?.trim()
  if (!raw && !model) return
  const url = raw && URL.parse(raw)
  if (
    !raw ||
    !url ||
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    /[?#\\]/.test(raw) ||
    !/^[a-z0-9.-]+$/i.test(url.hostname) ||
    !url.hostname.includes(".") ||
    url.hostname.endsWith(".") ||
    url.hostname.endsWith(".localhost") ||
    /^\d+\.\d+\.\d+\.\d+$/.test(url.hostname) ||
    !model ||
    /[\s#]/.test(model)
  )
    throw new Error("Set OPENCODE_COMPANY_BASE_URL to an HTTPS domain and OPENCODE_COMPANY_MODEL to a model ID.")
  if (!process.env[keyName]?.trim()) throw new Error("Set OPENCODE_COMPANY_API_KEY before starting OpenCode.")
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === "0")
    throw new Error("Office mode requires certificate verification.")
  const limit = process.env.OPENCODE_COMPANY_RPM?.trim()
  const requestsPerMinute = limit ? Number(limit) : undefined
  if (requestsPerMinute !== undefined && (!Number.isSafeInteger(requestsPerMinute) || requestsPerMinute < 1))
    throw new Error("OPENCODE_COMPANY_RPM must be a positive integer.")
  endpoint = { baseURL: url.href.replace(/\/+$/, ""), model, requestsPerMinute }
}

// Exact commands only. Never infer safety from a program name or the first word.
const routine = [
  "pwd",
  "git --version",
  "python --version",
  "python3 --version",
  "pip --version",
  "pip3 --version",
  "node --version",
  "node -v",
  "bun --version",
  "ls",
  "ls -l",
  "ls -a",
  "ls -la",
  "ls -al",
  "dir",
  "Get-Location",
  "Get-ChildItem",
  "git status",
  "git status -s",
  "git status --short",
  "git status --porcelain",
  "git diff",
  "git diff --stat",
  "git diff --name-only",
  "git diff --cached",
  "git diff --staged",
  "git branch",
  "git branch --show-current",
  "git rev-parse HEAD",
  "git ls-files",
]

export function routineCommand(command: string) {
  return routine.includes(command.trim())
}

export function configuration(company = endpoint) {
  return {
    share: "disabled",
    update: "disable",
    policies: [
      ...[
        "provider.use",
        "integration.connect",
        "mcp.use",
        "plugin.use",
        "websearch.use",
        "experimental.server.pair",
      ].map((action) => ({ action, resource: "*", effect: "deny" })),
      { action: "experimental.tool.auto", resource: "shell:*", effect: "deny" },
      ...routine.map((command) => ({
        action: "experimental.tool.auto",
        resource: "shell:" + command,
        effect: "allow",
      })),
      { action: "tool.use", resource: "webfetch:*", effect: "deny" },
      { action: "experimental.permission.save", resource: "shell:*", effect: "deny" },
      ...(company ? [{ action: "provider.use", resource: "company", effect: "allow" }] : []),
    ],
    ...(company && {
      model: { providerID: "company", model: company.model },
      providers: {
        company: {
          name: "Company",
          package: "@opencode/ai/providers/openai-compatible",
          env: [keyName],
          settings: {
            baseURL: company.baseURL,
            ...(company.requestsPerMinute && { requestsPerMinute: company.requestsPerMinute }),
          },
          models: { [company.model]: {} },
        },
      },
    }),
  }
}

export function local(host: string) {
  return ["", "localhost", "127.0.0.1", "[::1]", "::1"].includes(host.toLowerCase())
}

export function permits(url: URL, input: Request | string | URL, init?: RequestInit) {
  if (local(url.hostname)) return true
  if (!endpoint || url.href !== endpoint.baseURL + "/chat/completions") return false
  const request = input instanceof Request ? input : undefined
  const key = process.env[keyName]?.trim()
  const headers = new Headers(init?.headers ?? request?.headers)
  return (
    !!key &&
    (init?.method ?? request?.method)?.toUpperCase() === "POST" &&
    headers.get("authorization") === "Bearer " + key
  )
}
