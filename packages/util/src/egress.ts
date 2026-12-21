import { isMetadataHost } from "./metadata-host.js"
import * as Office from "./office.js"
export * as Egress from "./egress.js"

import net from "node:net"

/**
 * Installs the process-level egress guard. Only local IPC and authenticated
 * company chat fetches (when office mode is initialized) are permitted.
 * Child processes retain host networking.
 */

const installed = Symbol.for("opencode.egress.installed")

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
        "Only the configured company chat endpoint is available.",
    )
    this.host = host
    this.via = via
    this.name = "EgressBlockedError"
  }
}

/**
 * Installs the guard on this process once; later calls do nothing. Returns a function that removes it.
 */
export function install() {
  const scope = globalThis as typeof globalThis & { [installed]?: true }
  if (scope[installed]) return () => {}
  scope[installed] = true
  const office = Office.enabled()
  const endpoint = Office.current()
  if (office && endpoint && isMetadataHost(new URL(endpoint.baseURL).hostname))
    throw new Error("Metadata endpoints are forbidden")
  const check = Office.local

  const fetch = globalThis.fetch
  const WebSocket = globalThis.WebSocket
  const connect = net.Socket.prototype.connect
  const guardedFetch = async (input: Request | string | URL, init?: RequestInit): Promise<Response> => {
    const rawUrl = input instanceof Request ? input.url : String(input)
    let url = URL.parse(rawUrl)
    if (!url) throw new BlockedError(rawUrl, "fetch")
    if (office && !network(url.protocol) && !["data:", "blob:"].includes(url.protocol)) {
      throw new BlockedError(url.protocol, "fetch")
    }
    if (!network(url.protocol)) return fetch(input, init)
    if (office && !Office.local(url.hostname)) {
      if (!Office.permits(url, input, init)) throw new BlockedError(url.hostname, "fetch")
      // Bun fetch is the only remote transport. Never follow a redirect, including to localhost.
      return fetch(input, { ...init, redirect: "error", tls: { rejectUnauthorized: true } } as RequestInit)
    }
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
