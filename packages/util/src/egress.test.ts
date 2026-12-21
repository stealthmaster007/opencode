import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import http from "node:http"
import net from "node:net"
import { Egress } from "./egress.js"

describe("install", () => {
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch(request) {
      const url = new URL(request.url)
      if (url.pathname === "/redirect-public") {
        return new Response(null, { status: 302, headers: { location: "https://api.openai.com/v1/models" } })
      }
      if (url.pathname === "/redirect-metadata") {
        return new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest/meta-data/" } })
      }
      if (url.pathname === "/redirect-local") {
        return new Response(null, { status: 302, headers: { location: "/final" } })
      }
      if (url.pathname === "/redirect-loop") {
        return new Response(null, { status: 302, headers: { location: "/redirect-loop" } })
      }
      if (url.pathname === "/redirect-307") {
        return new Response(null, { status: 307, headers: { location: "/echo-method" } })
      }
      if (url.pathname === "/echo-method") {
        return request.text().then((text) => new Response(`${request.method}:${text}`))
      }
      if (url.pathname === "/final") {
        return new Response("final-ok")
      }
      return new Response("ok")
    },
  })
  const state = { restore: () => {} }
  beforeAll(() => {
    state.restore = Egress.install()
  })
  afterAll(() => {
    state.restore()
    server.stop(true)
  })

  test("lets fetch reach the machine itself", async () => {
    expect(await (await fetch(server.url)).text()).toBe("ok")
  })

  test("rejects fetch to a public host before connecting", async () => {
    await expect(fetch("https://api.openai.com/v1/models")).rejects.toBeInstanceOf(Egress.BlockedError)
  })

  test("blocks a redirect from an allowed host to a public host", async () => {
    await expect(fetch(new URL("/redirect-public", server.url))).rejects.toBeInstanceOf(Egress.BlockedError)
  })

  test("blocks a redirect from an allowed host to a metadata IP", async () => {
    await expect(fetch(new URL("/redirect-metadata", server.url))).rejects.toBeInstanceOf(Egress.BlockedError)
  })

  test("follows relative redirects to allowed destinations", async () => {
    const response = await fetch(new URL("/redirect-local", server.url))
    expect(response.status).toBe(200)
    expect(await response.text()).toBe("final-ok")
  })

  test("preserves explicit redirect manual and error modes", async () => {
    const manual = await fetch(new URL("/redirect-public", server.url), { redirect: "manual" })
    expect(manual.status).toBe(302)
    await manual.body?.cancel()

    await expect(fetch(new URL("/redirect-local", server.url), { redirect: "error" })).rejects.toThrow()
  })

  test("caps redirect hops and rejects non-replayable bodies on 307/308", async () => {
    await expect(fetch(new URL("/redirect-loop", server.url))).rejects.toThrow("Too many redirects")

    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("payload"))
        controller.close()
      },
    })
    await expect(
      fetch(new URL("/redirect-307", server.url), {
        method: "POST",
        body: stream,
        duplex: "half",
      } as RequestInit),
    ).rejects.toThrow("non-replayable")

    const replayed = await fetch(new URL("/redirect-307", server.url), {
      method: "POST",
      body: "payload",
    })
    expect(await replayed.text()).toBe("POST:payload")

    const replayedRequest = await fetch(
      new Request(new URL("/redirect-307", server.url), {
        method: "POST",
        body: "from-request",
      }),
    )
    expect(await replayedRequest.text()).toBe("POST:from-request")
  })

  test("fails closed on malformed fetch URLs", async () => {
    await expect(fetch("not a valid url")).rejects.toBeInstanceOf(Egress.BlockedError)
  })

  test("preserves caller options across redirects", async () => {
    state.restore()
    const rawFetch = globalThis.fetch
    const seen: Record<string, unknown>[] = []
    globalThis.fetch = Object.assign(
      async (input: Request | string | URL, init?: RequestInit) => {
        seen.push({
          url: input instanceof Request ? input.url : String(input),
          tls: (init as Record<string, unknown> | undefined)?.tls,
          proxy: (init as Record<string, unknown> | undefined)?.proxy,
          timeout: (init as Record<string, unknown> | undefined)?.timeout,
          credentials: init?.credentials,
        })
        if (seen.length === 1) {
          return new Response(null, { status: 307, headers: { location: "http://127.0.0.1/final" } })
        }
        return new Response("ok")
      },
      rawFetch,
    )
    const uninstall = Egress.install()
    try {
      const response = await fetch("http://127.0.0.1/start", {
        method: "POST",
        body: "payload",
        credentials: "include",
        ...({ tls: { cert: "CERT", key: "KEY" }, proxy: "http://proxy.corp:8080", timeout: false } as RequestInit),
      })
      expect(await response.text()).toBe("ok")
      expect(seen).toHaveLength(2)
      expect(seen[1]).toMatchObject({
        url: "http://127.0.0.1/final",
        tls: { cert: "CERT", key: "KEY" },
        proxy: "http://proxy.corp:8080",
        timeout: false,
        credentials: "include",
      })
    } finally {
      uninstall()
      globalThis.fetch = rawFetch
      state.restore = Egress.install()
    }
  })

  test("rejects a public WebSocket", () => {
    expect(() => new WebSocket("wss://opencode.ai/socket")).toThrow(Egress.BlockedError)
  })

  test("fails a node:http request to a public host or metadata IP", async () => {
    const error = await new Promise<Error>((resolve) => http.get("http://8.8.8.8/").on("error", resolve))
    expect(error).toBeInstanceOf(Egress.BlockedError)
    const metadata = await new Promise<Error>((resolve) => http.get("http://169.254.169.254/").on("error", resolve))
    expect(metadata).toBeInstanceOf(Egress.BlockedError)
  })

  test("fails a raw socket to a public host and keeps local sockets working", async () => {
    const blocked = await new Promise<Error>((resolve) => net.connect(443, "1.1.1.1").on("error", resolve))
    expect(blocked).toBeInstanceOf(Egress.BlockedError)
    const local = net.connect(Number(server.port), "127.0.0.1")
    await new Promise((resolve) => local.once("connect", resolve))
    local.destroy()
  })
})
