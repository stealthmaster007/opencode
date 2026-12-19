export * as Egress from "./egress.js"

import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import net from "node:net"
import os from "node:os"
import path from "node:path"

/**
 * Outbound network guard for private deployments: once installed, every HTTP, WebSocket and TCP connection this
 * process opens must go to the machine itself, a private network address, an internal-only DNS suffix, or a host
 * listed in `OPENCODE_EGRESS_ALLOW`. Anything else fails before a byte is sent.
 *
 * The in-process guard matches hosts by name or IP literal, never by DNS resolution, so its decision does not depend on
 * what a resolver answers. Allowing a host from a provider's `baseURL` automatically would let a repository's
 * `opencode.json` open a route out, so only the environment and allowlist files can: `egress-allow.txt` in the user's
 * config directory and in the system config directory (for administrators). The files are read for each connection,
 * so additions and revocations take effect immediately.
 *
 * Covers `fetch`, `WebSocket` and `node:net` sockets, which `node:http`, `node:https` and `node:tls` use in Bun and
 * Node. Child processes, including shell commands and MCP servers, are outside this in-process guard and retain their
 * normal network access.
 */

export const variable = "OPENCODE_EGRESS_ALLOW"

const installed = Symbol.for("opencode.egress.installed")

// DNS names that cannot resolve on the public internet (RFC 6761, RFC 6762, RFC 8375, ICANN's reserved `.internal`).
const internalSuffixes = [".localhost", ".local", ".internal", ".lan", ".home.arpa"]

const metadataHosts = new Set([
  "metadata",
  "metadata.google.internal",
  "metadata.goog",
  "instance-data",
  "instance-data.ec2.internal",
  "metadata.azure.internal",
  "metadata.packet.net",
  "metadata.platformequinix.com",
])

const maxRedirects = 10
const redirectStatuses = new Set([301, 302, 303, 307, 308])
const redirectBodyHeaders = ["content-encoding", "content-language", "content-length", "content-location", "content-type"]
const redirectCredentialHeaders = ["authorization", "cookie", "proxy-authorization"]

export class BlockedError extends Error {
  readonly code = "EGRESS_BLOCKED"
  readonly host: string
  readonly via: string
  constructor(host: string, via: string) {
    super(
      `Blocked outbound ${via} connection to ${host}: the private policy does not allow this destination. ` +
        `Add public provider hosts through the TUI, ${userFile()}, or ${variable}; cloud metadata stays blocked.`,
    )
    this.host = host
    this.via = via
    this.name = "EgressBlockedError"
  }
}

/**
 * `OPENCODE_EGRESS_ALLOW` as comma-separated hosts/IPs or `*.example.com` patterns for a domain and its subdomains.
 */
export function patterns(value = process.env[variable]) {
  return (value ?? "")
    .split(",")
    .map((item) => normalize(item))
    .filter(Boolean)
}

export function allowed(host: string, allow: readonly string[] = patterns()) {
  const name = normalize(host)
  // No host means a Unix socket, a named pipe, or Node's own default of localhost.
  if (!name || name === "localhost") return true
  if (isMetadataHost(name)) return false
  const ip = parseIp(name)
  if (ip?.family === 4) return !isMetadataV4(ip.address) && privateV4(ip.address)
  if (ip?.family === 6) return !isMetadataV6(ip.address) && privateV6(ip.address)
  if (internalSuffixes.some((suffix) => name.endsWith(suffix))) return true
  return allow.some((pattern) => matches(name, pattern))
}

/** The allowlist file in the user's config directory. */
export function userFile() {
  const config =
    process.env.OPENCODE_CONFIG_DIR ??
    path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "opencode")
  return path.join(config, "egress-allow.txt")
}

/** The allowlist file in the system config directory, beside the managed `opencode.json`. */
export function systemFile() {
  if (process.platform === "win32")
    return path.join(process.env.ProgramData || "C:\\ProgramData", "opencode", "egress-allow.txt")
  if (process.platform === "darwin") return "/Library/Application Support/opencode/egress-allow.txt"
  return "/etc/opencode/egress-allow.txt"
}

/** Adds a host pattern to the user's allowlist file, creating it when needed. */
export function allowHost(host: string) {
  const pattern = normalizePattern(host)
  const file = userFile()
  mkdirSync(path.dirname(file), { recursive: true })
  const existing = readText(file)
  if (readFile(file).includes(pattern)) return
  appendFileSync(file, `${existing && !existing.endsWith("\n") ? "\n" : ""}${pattern}\n`)
}

/** Hosts managed by this user; system-wide entries are deliberately read-only. */
export function listUserHosts() {
  return [...new Set(readFile(userFile()))]
}

/** Removes one exact host pattern from the user allowlist without changing unrelated entries or comments. */
export function removeHost(host: string) {
  const pattern = normalize(host)
  if (!pattern) return false
  const file = userFile()
  const lines = readText(file).split(/\r?\n/)
  let removed = false
  const next = lines.flatMap((line) => {
    const commentAt = line.indexOf("#")
    const entries = patterns(commentAt < 0 ? line : line.slice(0, commentAt))
    if (!entries.includes(pattern)) return [line]
    removed = true
    const remaining = entries.filter((entry) => entry !== pattern).join(", ")
    const comment = commentAt < 0 ? "" : line.slice(commentAt).trimStart()
    const content = [remaining, comment].filter(Boolean).join(" ")
    return content ? [content] : []
  })
  if (!removed) return false
  const contents = next.join("\n").replace(/\n+$/, "")
  writeFileSync(file, contents ? `${contents}\n` : "")
  return true
}

/** Patterns from a file: one or more per line, comma-separated, with `#` starting a comment. */
export function readFile(file: string) {
  return readText(file)
    .split(/\r?\n/)
    .flatMap((line) => patterns(line.replace(/#.*$/, "")))
}

// A missing or unreadable allowlist file allows nothing extra.
function readText(file: string) {
  try {
    return readFileSync(file, "utf8")
  } catch {
    return ""
  }
}

/**
 * Installs the guard on this process once; later calls do nothing. Returns a function that removes it. Without
 * `allow`, it allows what `OPENCODE_EGRESS_ALLOW` and the two allowlist files list.
 */
export function install(allow?: readonly string[]) {
  const scope = globalThis as typeof globalThis & { [installed]?: true }
  if (scope[installed]) return () => {}
  scope[installed] = true
  const check = allow ? (host: string) => allowed(host, allow) : configured()

  const fetch = globalThis.fetch
  const WebSocket = globalThis.WebSocket
  const connect = net.Socket.prototype.connect
  const guardedFetch = async (input: Request | string | URL, init?: RequestInit): Promise<Response> => {
    const rawUrl = input instanceof Request ? input.url : String(input)
    let url = URL.parse(rawUrl)
    if (!url) throw new BlockedError(rawUrl, "fetch")
    if (!network(url.protocol)) return fetch(input, init)
    if (!check(url.hostname)) throw new BlockedError(url.hostname, "fetch")

    const mode = init?.redirect ?? (input instanceof Request ? input.redirect : "follow")
    if (mode !== "follow") return fetch(input, init)

    let currentInput: Request | string | URL = input
    let currentInit: RequestInit = { ...init, redirect: "manual" }
    let method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase()
    let headers: Headers | undefined
    const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined)
    let body: BodyInit | null | undefined =
      init?.body !== undefined ? init.body : input instanceof Request ? input.body : undefined
    const streamInitBody = typeof ReadableStream !== "undefined" && init?.body instanceof ReadableStream
    const requestHasBody = input instanceof Request && input.body !== null && init?.body === undefined
    let replayRequest: Request | undefined
    let bufferedBody: ArrayBuffer | undefined
    if (requestHasBody && !input.bodyUsed && method !== "GET" && method !== "HEAD") {
      try {
        replayRequest = input.clone()
      } catch {
        replayRequest = undefined
      }
    }

    // Keep caller options (such as Bun's `tls`, `proxy`, `timeout`, `credentials`, `keepalive`, etc.) across redirects.
    const preservedInit: Record<string, unknown> = {}
    if (input instanceof Request) {
      preservedInit.credentials = input.credentials
      preservedInit.mode = input.mode
      preservedInit.cache = input.cache
      preservedInit.integrity = input.integrity
      preservedInit.referrer = input.referrer
      preservedInit.referrerPolicy = input.referrerPolicy
      preservedInit.keepalive = input.keepalive
    }
    if (init) {
      for (const [key, value] of Object.entries(init)) {
        if (key === "method" || key === "headers" || key === "body" || key === "redirect" || key === "signal") continue
        if (value !== undefined) preservedInit[key] = value
      }
    }

    try {
      for (let hop = 0; ; hop += 1) {
        const response = await fetch(currentInput, currentInit)
        const location = response.headers.get("location")
        if (!redirectStatuses.has(response.status) || location === null) return response

        await response.body?.cancel().catch(() => undefined)
        if (hop >= maxRedirects) throw new TypeError(`Too many redirects (more than ${maxRedirects})`)

        const next = URL.parse(location, url.href)
        if (!next) throw new TypeError("Redirect target URL is invalid")
        if (next.protocol !== "http:" && next.protocol !== "https:") {
          throw new BlockedError(next.hostname || next.protocol, "fetch")
        }
        if (!check(next.hostname)) throw new BlockedError(next.hostname, "fetch")

        const nextHeaders =
          headers ??
          (headers = new Headers(
            init?.headers !== undefined ? init.headers : input instanceof Request ? input.headers : undefined,
          ))

        const downgradeToGet =
          response.status === 303 || ((response.status === 301 || response.status === 302) && method === "POST")
        if (downgradeToGet) {
          if (method !== "HEAD") method = "GET"
          body = undefined
          bufferedBody = undefined
          if (replayRequest) {
            void replayRequest.body?.cancel().catch(() => undefined)
            replayRequest = undefined
          }
          redirectBodyHeaders.forEach((header) => nextHeaders.delete(header))
        } else if (body !== undefined && body !== null) {
          if (streamInitBody || (requestHasBody && !replayRequest && bufferedBody === undefined)) {
            throw new TypeError("Cannot follow redirect with a non-replayable request body")
          }
          if (replayRequest && bufferedBody === undefined) {
            bufferedBody = await replayRequest.arrayBuffer()
            replayRequest = undefined
          }
          if (bufferedBody !== undefined) body = bufferedBody.slice(0)
        }

        if (next.origin !== url.origin) {
          redirectCredentialHeaders.forEach((header) => nextHeaders.delete(header))
        }

        url = next
        currentInput = next
        currentInit = {
          ...(preservedInit as RequestInit),
          method,
          headers: nextHeaders,
          redirect: "manual",
          ...(signal ? { signal } : {}),
          ...(body !== undefined && body !== null ? { body } : {}),
        }
      }
    } finally {
      if (replayRequest) void replayRequest.body?.cancel().catch(() => undefined)
    }
  }
  const preconnect =
    "preconnect" in fetch && typeof fetch.preconnect === "function"
      ? (url: string | URL, options?: unknown) => {
          const target = URL.parse(String(url))
          if (target && network(target.protocol) && !check(target.hostname)) {
            throw new BlockedError(target.hostname, "fetch")
          }
          return (fetch.preconnect as (url: string | URL, options?: unknown) => void)(url, options)
        }
      : undefined
  globalThis.fetch = Object.assign(guardedFetch, fetch, preconnect ? { preconnect } : {})

  if (typeof WebSocket === "function") {
    globalThis.WebSocket = new Proxy(WebSocket, {
      construct(target, args) {
        const url = new URL(String(args[0]))
        if (!check(url.hostname)) throw new BlockedError(url.hostname, "WebSocket")
        return new target(...(args as ConstructorParameters<typeof WebSocket>))
      },
    })
  }

  net.Socket.prototype.connect = function (this: net.Socket, ...args: unknown[]) {
    const host = target(args)
    if (check(host)) return connect.apply(this, args as Parameters<typeof connect>)
    // `connect` reports failures as an `error` event after it returns, so a blocked socket does the same.
    process.nextTick(() => this.destroy(new BlockedError(host, "socket")))
    return this
  } as typeof connect

  return () => {
    globalThis.fetch = fetch
    globalThis.WebSocket = WebSocket
    net.Socket.prototype.connect = connect
    delete scope[installed]
  }
}

/** Checks hosts against the current environment and allowlist files. Edits take effect on the next connection. */
export function configured() {
  return (host: string) => allowed(host, [...patterns(), ...[systemFile(), userFile()].flatMap((file) => readFile(file))])
}

function network(protocol: string) {
  return protocol === "http:" || protocol === "https:" || protocol === "ws:" || protocol === "wss:"
}

/** The host a `Socket#connect` call dials. Bun and Node pass `[options, callback]` as one array from `tls.connect`. */
function target(args: readonly unknown[]): string {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0]
  if (typeof first === "object" && first !== null) {
    const options = first as { host?: unknown; hostname?: unknown; path?: unknown }
    if (typeof options.path === "string" && options.path) return ""
    const host = options.host ?? options.hostname
    return typeof host === "string" ? host : ""
  }
  // `connect(path)` is a Unix socket; `connect(port, host?)` dials `host` or localhost.
  if (typeof first === "string" && !/^\d+$/.test(first)) return ""
  const second = Array.isArray(args[0]) ? args[0][1] : args[1]
  return typeof second === "string" ? second : ""
}

function normalize(host: string) {
  return host
    .trim()
    .toLowerCase()
    .replace(/^\[(.*)\]$/, "$1")
    .replace(/\.+$/, "")
}

function normalizePattern(value: string) {
  const pattern = normalize(value)
  const wildcard = pattern.startsWith("*.")
  const host = wildcard ? pattern.slice(2) : pattern
  const domain = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?))*$/
  if (
    !pattern ||
    pattern === "*" ||
    (pattern.includes("*") && !wildcard) ||
    (net.isIP(host) === 0 && !domain.test(host))
  ) {
    throw new TypeError(`Invalid host pattern: ${value}`)
  }
  if (isMetadataHost(host) || isMetadataAddress(host)) {
    throw new TypeError(`Cloud metadata host patterns cannot be allowed: ${value}`)
  }
  return pattern
}

function isMetadataHost(name: string) {
  return metadataHosts.has(name) || name.endsWith(".metadata.google.internal")
}

function isMetadataAddress(host: string) {
  const ip = parseIp(host)
  if (ip?.family === 4) return isMetadataV4(ip.address)
  if (ip?.family === 6) return isMetadataV6(ip.address)
  return false
}

function parseIp(name: string): { address: string; family: 4 | 6 } | undefined {
  const zoneIndex = name.indexOf("%")
  const bare = zoneIndex >= 0 ? name.slice(0, zoneIndex) : name
  const version = net.isIP(bare)
  if (version === 4) return { address: bare, family: 4 }
  if (version === 6) return { address: bare, family: 6 }
  if (!bare.includes(":") && /^[0-9a-fx.]+$/i.test(bare)) {
    const parsed = URL.parse(`http://${bare}/`)
    if (parsed && net.isIP(parsed.hostname) === 4) return { address: parsed.hostname, family: 4 }
  }
  return undefined
}

function matches(host: string, pattern: string) {
  if (pattern.startsWith("*.")) return host.endsWith(pattern.slice(1)) || host === pattern.slice(2)
  return host === pattern
}

function isMetadataV4(address: string) {
  const [a, b, c, d] = address.split(".").map(Number)
  // AWS/GCP/Azure/DO/Oracle IMDS, AWS ECS task metadata, AWS EKS Pod Identity, Alibaba IMDS.
  return (
    (a === 169 && b === 254 && c === 169 && d === 254) ||
    (a === 169 && b === 254 && c === 170 && (d === 2 || d === 23)) ||
    (a === 100 && b === 100 && c === 100 && d === 200)
  )
}

function privateV4(address: string) {
  const [a, b] = address.split(".").map(Number)
  return (
    a === 10 ||
    a === 127 ||
    a === 0 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254) ||
    // Carrier-grade NAT space, which VPNs such as Tailscale use for private hosts.
    (a === 100 && b >= 64 && b <= 127)
  )
}

function parseV6Bytes(address: string) {
  let working = address
  const lastColon = working.lastIndexOf(":")
  const tail = lastColon >= 0 ? working.slice(lastColon + 1) : ""
  if (tail.includes(".")) {
    const parts = tail.split(".").map(Number)
    const hi = ((parts[0] << 8) | parts[1]).toString(16)
    const lo = ((parts[2] << 8) | parts[3]).toString(16)
    working = `${working.slice(0, lastColon)}:${hi}:${lo}`
  }
  const halves = working.split("::")
  const left = halves[0] ? halves[0].split(":").filter(Boolean) : []
  const right = halves.length === 2 && halves[1] ? halves[1].split(":").filter(Boolean) : []
  const groups = new Uint16Array(8)
  left.forEach((part, index) => {
    groups[index] = Number.parseInt(part, 16)
  })
  const rightStart = 8 - right.length
  right.forEach((part, index) => {
    groups[rightStart + index] = Number.parseInt(part, 16)
  })
  const bytes = new Uint8Array(16)
  for (let i = 0; i < 8; i += 1) {
    bytes[i * 2] = (groups[i] >>> 8) & 0xff
    bytes[i * 2 + 1] = groups[i] & 0xff
  }
  return bytes
}

function embeddedV4(bytes: Uint8Array): { address: string; mapped: boolean } | undefined {
  const zeros = (start: number, end: number) => {
    for (let i = start; i < end; i += 1) if (bytes[i] !== 0) return false
    return true
  }
  const v4 = (offset: number) => `${bytes[offset]}.${bytes[offset + 1]}.${bytes[offset + 2]}.${bytes[offset + 3]}`
  // ::ffff:0:0/96 (IPv4-mapped)
  if (zeros(0, 10) && bytes[10] === 0xff && bytes[11] === 0xff) return { address: v4(12), mapped: true }
  // ::ffff:0:0:0/96 (IPv4-translated)
  if (zeros(0, 8) && bytes[8] === 0xff && bytes[9] === 0xff && bytes[10] === 0 && bytes[11] === 0) {
    return { address: v4(12), mapped: false }
  }
  // 64:ff9b::/96 (NAT64) and 64:ff9b:1::/48 (local NAT64)
  if (bytes[0] === 0 && bytes[1] === 0x64 && bytes[2] === 0xff && bytes[3] === 0x9b) {
    if (zeros(4, 12) || (bytes[4] === 0 && bytes[5] === 1 && zeros(6, 12))) {
      return { address: v4(12), mapped: false }
    }
  }
  // 2002::/16 (6to4)
  if (bytes[0] === 0x20 && bytes[1] === 0x02) return { address: v4(2), mapped: false }
  return undefined
}

function isMetadataV6(address: string) {
  const bytes = parseV6Bytes(address)
  const embedded = embeddedV4(bytes)
  if (embedded) return isMetadataV4(embedded.address)
  // fd00:ec2::254 (AWS IPv6 IMDS) and fd00:ec2::23 (AWS IPv6 EKS Pod Identity)
  const isAwsPrefix =
    bytes[0] === 0xfd &&
    bytes[1] === 0x00 &&
    bytes[2] === 0x0e &&
    bytes[3] === 0xc2 &&
    bytes.slice(4, 14).every((byte) => byte === 0)
  return isAwsPrefix && ((bytes[14] === 0x02 && bytes[15] === 0x54) || (bytes[14] === 0x00 && bytes[15] === 0x23))
}

function privateV6(address: string) {
  const bytes = parseV6Bytes(address)
  if (bytes.every((byte) => byte === 0)) return true
  if (bytes.slice(0, 15).every((byte) => byte === 0) && bytes[15] === 1) return true
  const embedded = embeddedV4(bytes)
  if (embedded) return embedded.mapped && privateV4(embedded.address)
  // fc00::/7 unique local, fe80::/10 link-local.
  return (bytes[0] & 0xfe) === 0xfc || (bytes[0] === 0xfe && (bytes[1] & 0xc0) === 0x80)
}
