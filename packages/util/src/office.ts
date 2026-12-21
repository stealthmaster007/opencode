import { isMetadataHost } from "./metadata-host.js"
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

const credential = { service: "opencode.private.company", name: "gateway" }
type Connection = { baseURL: string; model: string; token: string }
type Store = Pick<typeof Bun.secrets, "get" | "set">
let fromEnvironment = false
const discoveries = new WeakSet<Request>()

export function managed() {
  return fromEnvironment
}

export function baseURL(raw: string) {
  const url = URL.parse(raw.trim())
  if (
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
    isMetadataHost(url.hostname)
  )
    throw new Error("Enter a company HTTPS base URL without credentials, query or fragment.")
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === "0")
    throw new Error("Office mode requires certificate verification.")
  return url.href.replace(/\/+$/, "")
}

function validateToken(value: string) {
  const token = value.trim()
  if (!/^[!-~]+$/.test(token)) throw new Error("Enter the access token without the Bearer prefix or spaces.")
  return token
}

function validModel(value: unknown): value is string {
  return typeof value === "string" && /^[^\s#\x00-\x1f\x7f-\x9f]{1,512}$/.test(value)
}

function validate(input: Connection) {
  const url = baseURL(input.baseURL)
  const model = input.model.trim()
  if (!validModel(model)) throw new Error("Enter a valid model ID.")
  return { baseURL: url, model, token: validateToken(input.token) }
}

function activate(input: Connection) {
  const { baseURL, model, token } = validate(input)
  const limit = process.env.OPENCODE_COMPANY_RPM?.trim()
  const requestsPerMinute = limit ? Number(limit) : undefined
  if (requestsPerMinute !== undefined && (!Number.isSafeInteger(requestsPerMinute) || requestsPerMinute < 1))
    throw new Error("OPENCODE_COMPANY_RPM must be a positive integer.")
  process.env.OPENCODE_COMPANY_BASE_URL = baseURL
  process.env.OPENCODE_COMPANY_MODEL = model
  process.env[keyName] = token
  endpoint = { baseURL, model, requestsPerMinute }
}

export function initialize() {
  active = true
  endpoint = undefined
  const baseURL = process.env.OPENCODE_COMPANY_BASE_URL ?? ""
  const model = process.env.OPENCODE_COMPANY_MODEL ?? ""
  fromEnvironment = !!(baseURL || model)
  if (fromEnvironment) activate({ baseURL, model, token: process.env[keyName] ?? "" })
}

// Never pair the token from one source with an endpoint from another.
export async function restore(store?: Store) {
  if (!active || endpoint || fromEnvironment) return
  try {
    const saved = await (store ?? Bun.secrets).get(credential)
    if (saved) activate(JSON.parse(saved))
  } catch {
    // Missing or locked system vault. /connect can still configure this session.
  }
}

export async function connect(input: Connection, restart: () => Promise<void>, store?: Store) {
  if (fromEnvironment) throw new Error("Remove the company environment settings and relaunch to use /connect.")
  const next = validate(input)
  const previous = endpoint
  const token = process.env[keyName]
  activate(next)
  try {
    await restart()
  } catch {
    endpoint = previous
    for (const [key, value] of Object.entries({
      OPENCODE_COMPANY_BASE_URL: previous?.baseURL,
      OPENCODE_COMPANY_MODEL: previous?.model,
      [keyName]: token,
    })) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    throw new Error("Could not restart the local server. Please try again.")
  }
  try {
    await (store ?? Bun.secrets).set({ ...credential, value: JSON.stringify(next) })
    return true
  } catch {
    return false
  }
}

export async function discover(raw: string, value: string, signal?: AbortSignal) {
  const url = baseURL(raw)
  const token = validateToken(value)
  const timeout = AbortSignal.timeout(15000)
  const request = new Request(url + "/models", {
    headers: { authorization: "Bearer " + token, accept: "application/json" },
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    redirect: "error",
  })
  // Only this exact, single-use request may query the candidate endpoint.
  discoveries.add(request)
  const response = await fetch(request).catch(() => undefined)
  if (!response)
    throw new Error("Model discovery failed. Check the HTTPS URL and certificate, or enter a model manually.")
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)
    if (response.status === 401 || response.status === 403)
      throw new Error("Gateway refused the token or model listing. Check your access.")
    return []
  }
  const body = (await response.json().catch(() => undefined)) as { data?: { id?: unknown }[] } | undefined
  if (!Array.isArray(body?.data)) return []
  return [...new Set(body.data.map((item) => item?.id).filter(validModel))].sort()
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
  if (input instanceof Request && !init && discoveries.delete(input)) return true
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
