import { isMetadataHost } from "./metadata-host.js"
// Installed by the private CLI entrypoint before any service or TUI is initialized.
// Keep the key out of the configuration document, UI, URLs and diagnostics.
export const keyName = "OPENCODE_COMPANY_API_KEY"
export type Endpoint = { baseURL: string; model: string; context?: number; requestsPerMinute?: number }
let active = false
let endpoint: Endpoint | undefined

export function enabled() {
  return active
}

export function current() {
  return endpoint
}

const credential = { service: "opencode.private.company", name: "gateway" }
export type Access = { token: string } | { tokenEnv: string }
type Connection = { baseURL: string; model: string; context?: number } & Access
export const defaultTokenEnv = "DELTA_LLM_API_KEY"
const protectedNames = new Set([keyName, defaultTokenEnv])
let launchKey: string | undefined

export function isTokenVariable(name: string) {
  return protectedNames.has(name.toUpperCase())
}

export function resolveToken(access: Access) {
  if (!("tokenEnv" in access)) return validateToken(access.token)
  const name = access.tokenEnv
  if (typeof name !== "string" || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name))
    throw new Error("Enter only the environment variable name, for example COMPANY_API_TOKEN.")
  const normalized = name.toUpperCase()
  if (/^OPENCODE_(PASSWORD|SERVER_PASSWORD|COMPANY_(BASE_URL|MODEL|CONTEXT|RPM|TOKEN_ENV))$/.test(normalized))
    throw new Error("Choose a dedicated token variable instead of a reserved OpenCode setting.")
  // The canonical key is overwritten when a connection is activated. Never reuse a
  // pasted or restored token as a launch credential for another gateway.
  const value = normalized === keyName ? launchKey : Object.hasOwn(process.env, name) ? process.env[name] : undefined
  if (!value?.trim()) throw new Error("Token variable missing or empty. Set it before launching OpenCode.")
  protectedNames.add(normalized)
  return validateToken(value)
}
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

export type DiscoveredModel = { id: string; context?: number }

function validContext(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0
}

// OpenAI's base /models schema only guarantees IDs. Read common gateway
// extensions without treating output token caps as a context window.
function contextWindow(item: Record<string, unknown>) {
  const limits = item.limit
  const info = item.model_info
  return [
    item.context_length,
    item.context_window,
    item.max_context_length,
    item.max_model_len,
    limits && typeof limits === "object" && "context" in limits ? limits.context : undefined,
    info && typeof info === "object" && "context_window" in info ? info.context_window : undefined,
  ].find(validContext)
}

function validate(input: Connection) {
  const url = baseURL(input.baseURL)
  const model = input.model.trim()
  if (!validModel(model)) throw new Error("Enter a valid model ID.")
  return {
    baseURL: url,
    model,
    ...("tokenEnv" in input ? { tokenEnv: input.tokenEnv } : { token: validateToken(input.token) }),
    context: validContext(input.context) ? input.context : undefined,
  }
}

function activate(input: Connection) {
  const { baseURL, model, context } = validate(input)
  const token = resolveToken(input)
  const limit = process.env.OPENCODE_COMPANY_RPM?.trim()
  const requestsPerMinute = limit ? Number(limit) : undefined
  if (requestsPerMinute !== undefined && (!Number.isSafeInteger(requestsPerMinute) || requestsPerMinute < 1))
    throw new Error("OPENCODE_COMPANY_RPM must be a positive integer.")
  process.env.OPENCODE_COMPANY_BASE_URL = baseURL
  process.env.OPENCODE_COMPANY_MODEL = model
  process.env[keyName] = token
  if ("tokenEnv" in input) process.env.OPENCODE_COMPANY_TOKEN_ENV = input.tokenEnv
  else delete process.env.OPENCODE_COMPANY_TOKEN_ENV
  // The standalone server inherits the selected model and its window on restart.
  if (context) process.env.OPENCODE_COMPANY_CONTEXT = String(context)
  else delete process.env.OPENCODE_COMPANY_CONTEXT
  endpoint = { baseURL, model, context, requestsPerMinute }
}

export function initialize() {
  launchKey = process.env[keyName]
  const source = process.env.OPENCODE_COMPANY_TOKEN_ENV
  if (source) protectedNames.add(source.toUpperCase())
  active = true
  endpoint = undefined
  const baseURL = process.env.OPENCODE_COMPANY_BASE_URL ?? ""
  const model = process.env.OPENCODE_COMPANY_MODEL ?? ""
  fromEnvironment = !!(baseURL || model)
  if (fromEnvironment)
    activate({
      baseURL,
      model,
      token: process.env[keyName] ?? "",
      context: Number(process.env.OPENCODE_COMPANY_CONTEXT),
    })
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
  const source = process.env.OPENCODE_COMPANY_TOKEN_ENV
  activate(next)
  try {
    await restart()
  } catch {
    endpoint = previous
    for (const [key, value] of Object.entries({
      OPENCODE_COMPANY_BASE_URL: previous?.baseURL,
      OPENCODE_COMPANY_MODEL: previous?.model,
      OPENCODE_COMPANY_CONTEXT: previous?.context?.toString(),
      [keyName]: token,
      OPENCODE_COMPANY_TOKEN_ENV: source,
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

export async function discover(raw: string, value: string, signal?: AbortSignal): Promise<DiscoveredModel[]> {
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
  const body = (await response.json().catch(() => undefined)) as { data?: Record<string, unknown>[] } | undefined
  if (!Array.isArray(body?.data)) return []
  const models = new Map<string, DiscoveredModel>()
  for (const item of body.data) {
    if (!validModel(item?.id)) continue
    const context = contextWindow(item)
    const previous = models.get(item.id)
    // A gateway may route one ID to several deployments. Use the smallest reported window.
    if (!previous || (context && (!previous.context || context < previous.context))) {
      models.set(item.id, context ? { id: item.id, context } : { id: item.id })
    }
  }
  return [...models.values()].sort((a, b) => a.id.localeCompare(b.id))
}

// Exact commands only. Never infer safety from a program name or the first word.
const diagnostics = ["opencode api get /api/info", "opencode api GET /api/info", "opencode --version"]
const routine = [
  ...diagnostics,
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
  "Get-ChildItem -Force",
  "Get-ChildItem -Name",
  "ls -Force",
  "rg --files",
  "git status -sb",
  "git log -1",
  "git log -1 --oneline",
  "git log --oneline -5",
  "git log --oneline -10",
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
  "git diff --cached --stat",
  "git diff --cached --name-only",
  ...["src", "test", "tests", "packages", "docs"].flatMap((dir) => [
    "ls " + dir,
    "ls -la " + dir,
    "dir " + dir,
    "Get-ChildItem " + dir,
  ]),
  ...["README.md", "package.json", "tsconfig.json"].flatMap((file) => ["cat " + file, "Get-Content " + file]),
].flatMap((command) => [command, command + " 2>&1"])

let cli: readonly string[] | undefined
export function registerCLI(command: readonly string[]) {
  cli = command
}

// Both shell backends already capture stdout and stderr together. Run the trusted
// executable directly so PATH, aliases and shell profiles cannot select another CLI.
export function diagnostic(command: string) {
  const raw = command.trim().replace(/ 2>&1$/, "")
  if (!diagnostics.includes(raw)) return
  const [program, ...args] = cli ?? []
  if (!program) return
  return { program, args: [...args, ...raw.split(" ").slice(1)] }
}

export function routineCommand(command: string) {
  return routine.includes(command.trim())
}

const modelLimits = new Map([
  ["thinkingmachines/Inkling-2-Small", { context: 1_048_576, output: 65_536 }],
  ["Qwen/Qwen3.8-Flash-Next", { context: 262_144, output: 262_144 }],
])

export function configuration(company = endpoint) {
  const defaults = company && modelLimits.get(company.model)
  const limit = company?.context ? { ...defaults, context: company.context } : defaults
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
            requestsPerMinute: company.requestsPerMinute ?? 30,
          },
          models: {
            [company.model]: limit ? { name: company.model, limit: { ...limit } } : {},
          },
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
