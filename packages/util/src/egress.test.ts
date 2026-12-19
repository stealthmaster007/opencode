import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import http from "node:http"
import net from "node:net"
import { Egress } from "./egress.js"

describe("allowed", () => {
  test.each([
    "localhost",
    "127.0.0.1",
    "10.20.30.40",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.2",
    "169.254.0.1",
    "100.64.0.3",
    "::1",
    "[::1]",
    "fd12:3456::1",
    "fe80::1",
    "::ffff:a00:1",
    "llm.internal",
    "gpu-box.local",
    "app.localhost",
    "",
  ])("reaches %p without configuration", (host) => {
    expect(Egress.allowed(host, [])).toBe(true)
  })

  test.each([
    "api.openai.com",
    "opencode.ai",
    "models.opencode.ai",
    "8.8.8.8",
    "172.32.0.1",
    "100.128.0.1",
    "2606:4700::1111",
    "::ffff:808:808",
    "internal.example.com",
  ])("blocks %p without configuration", (host) => {
    expect(Egress.allowed(host, [])).toBe(false)
  })

  test("reads exact hosts and subdomain wildcards from the allowlist", () => {
    const allow = Egress.patterns(" LLM.Corp.example , *.ai.corp.example ")
    expect(Egress.allowed("llm.corp.example", allow)).toBe(true)
    expect(Egress.allowed("vision.ai.corp.example", allow)).toBe(true)
    expect(Egress.allowed("ai.corp.example", allow)).toBe(true)
    expect(Egress.allowed("other.corp.example", allow)).toBe(false)
    expect(Egress.allowed("evilai.corp.example", allow)).toBe(false)
  })

  test("does not allow all public hosts when the allowlist says *", () => {
    expect(Egress.allowed("api.openai.com", Egress.patterns("*"))).toBe(false)
  })

  test.each([
    "169.254.169.254",
    "169.254.170.2",
    "169.254.170.23",
    "100.100.100.200",
    "2852039166",
    "0xa9fea9fe",
    "0251.0376.0251.0376",
    "::ffff:169.254.169.254",
    "::ffff:a9fe:a9fe",
    "0:0:0:0:0:ffff:a9fe:a9fe",
    "::ffff:0:169.254.169.254",
    "64:ff9b::169.254.169.254",
    "64:ff9b:1::a9fe:a9fe",
    "2002:a9fe:a9fe::",
    "fd00:ec2::254",
    "fd00:ec2::23",
    "[fd00:ec2::254%eth0]",
    "metadata",
    "metadata.google.internal",
    "sub.metadata.google.internal",
    "metadata.google.internal.",
    "metadata.goog",
    "instance-data",
    "instance-data.ec2.internal",
    "metadata.azure.internal",
    "metadata.packet.net",
    "metadata.platformequinix.com",
  ])("unconditionally blocks cloud metadata target %p even when allowlisted", (host) => {
    expect(Egress.allowed(host, [])).toBe(false)
    expect(Egress.allowed(host, Egress.patterns(`*,*.internal,${host}`))).toBe(false)
  })
})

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
    state.restore = Egress.install(["allowed.test"])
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
          return new Response(null, { status: 307, headers: { location: "https://allowed.test/final" } })
        }
        return new Response("ok")
      },
      rawFetch,
    )
    const uninstall = Egress.install(["allowed.test"])
    try {
      const response = await fetch("https://allowed.test/start", {
        method: "POST",
        body: "payload",
        credentials: "include",
        ...({ tls: { cert: "CERT", key: "KEY" }, proxy: "http://proxy.corp:8080", timeout: false } as RequestInit),
      })
      expect(await response.text()).toBe("ok")
      expect(seen).toHaveLength(2)
      expect(seen[1]).toMatchObject({
        url: "https://allowed.test/final",
        tls: { cert: "CERT", key: "KEY" },
        proxy: "http://proxy.corp:8080",
        timeout: false,
        credentials: "include",
      })
    } finally {
      uninstall()
      globalThis.fetch = rawFetch
      state.restore = Egress.install(["allowed.test"])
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

describe("allowlist files", () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "opencode-egress-"))
  const previous = process.env.OPENCODE_CONFIG_DIR
  const state = { restore: () => {} }
  beforeAll(() => {
    process.env.OPENCODE_CONFIG_DIR = directory
    state.restore = Egress.install()
  })
  afterAll(() => {
    state.restore()
    if (previous === undefined) delete process.env.OPENCODE_CONFIG_DIR
    else process.env.OPENCODE_CONFIG_DIR = previous
    rmSync(directory, { recursive: true, force: true })
  })

  test("reads hosts per line and comma, ignoring comments", () => {
    const file = path.join(directory, "list.txt")
    writeFileSync(file, "# company models\nllm.corp.example, *.ai.corp.example  # gateways\n\nOther.Example")
    expect(Egress.readFile(file)).toEqual(["llm.corp.example", "*.ai.corp.example", "other.example"])
    expect(Egress.readFile(path.join(directory, "missing.txt"))).toEqual([])
  })

  test("allows a host added to the user file while the guard is installed", async () => {
    await expect(fetch("http://llm.corp.example/v1/models")).rejects.toBeInstanceOf(Egress.BlockedError)
    writeFileSync(Egress.userFile(), "first.example")
    Egress.allowHost("LLM.corp.example")
    expect(Egress.readFile(Egress.userFile())).toEqual(["first.example", "llm.corp.example"])
    expect(Egress.configured()("llm.corp.example")).toBe(true)
  })

  test("lists, deduplicates, and removes user allowlist entries", () => {
    writeFileSync(Egress.userFile(), "# providers\nllm.corp.example, *.ai.corp.example\n")

    expect(Egress.listUserHosts()).toEqual(["llm.corp.example", "*.ai.corp.example"])
    Egress.allowHost("LLM.corp.example")
    expect(Egress.listUserHosts()).toEqual(["llm.corp.example", "*.ai.corp.example"])
    expect(Egress.removeHost("llm.corp.example")).toBe(true)
    expect(Egress.listUserHosts()).toEqual(["*.ai.corp.example"])
    expect(readFileSync(Egress.userFile(), "utf8")).toContain("# providers")
    expect(Egress.removeHost("llm.corp.example")).toBe(false)

    writeFileSync(Egress.userFile(), "https://invalid.example/path\n")
    expect(Egress.removeHost("https://invalid.example/path")).toBe(true)
    expect(Egress.listUserHosts()).toEqual([])
  })

  test("validates user-entered host patterns and rejects cloud metadata hosts", () => {
    expect(() => Egress.allowHost("https://llm.corp.example/path")).toThrow("host pattern")
    expect(() => Egress.allowHost("llm.corp.example\n*.evil.example")).toThrow("host pattern")
    expect(() => Egress.allowHost("*")).toThrow("host pattern")
    expect(() => Egress.allowHost("metadata.google.internal")).toThrow("metadata")
  })

  test("revokes a removed user allowlist entry without restarting the guard", () => {
    writeFileSync(Egress.userFile(), "llm.corp.example\n")
    const configured = Egress.configured()

    expect(configured("llm.corp.example")).toBe(true)
    writeFileSync(Egress.userFile(), "")
    expect(configured("llm.corp.example")).toBe(false)
  })

  test("reads OPENCODE_EGRESS_ALLOW dynamically after install", () => {
    const previousEnv = process.env[Egress.variable]
    delete process.env[Egress.variable]
    const configured = Egress.configured()
    try {
      expect(configured("late-env.example")).toBe(false)
      process.env[Egress.variable] = "late-env.example"
      expect(configured("late-env.example")).toBe(true)
    } finally {
      if (previousEnv === undefined) delete process.env[Egress.variable]
      else process.env[Egress.variable] = previousEnv
    }
  })
})
