import { expect, test } from "bun:test"
import { spawnSync } from "node:child_process"

// The private entrypoint modifies process globals. Keep the production import
// and transport stub in a child so other suites can exercise upstream mode.
test("office transport enforces one authenticated HTTPS chat route", () => {
  const result = spawnSync(
    process.execPath,
    [
      "-e",
      `
    import assert from "node:assert/strict"
    const calls = []
    globalThis.fetch = async (input, init) => {
      calls.push([String(input), init])
      return new Response("mock")
    }
    await import("./egress-install.ts")
    const office = await import("./office.ts")
    const base = "https://gateway.example.test:8443/v1"
    const route = base + "/chat/completions"
    const auth = {method:"POST", headers:{Authorization:"Bearer fake-test-key"}}
    for (const target of [
      "https://github.com", "https://registry.npmjs.org", "https://models.opencode.ai",
      "https://10.0.0.1", "https://other.internal", "http://169.254.169.254",
      "https://other.example.test", base + "/models", route + "?other=true",
      route.replace("https:", "http:"), route.replace(":8443", ""),
    ]) await assert.rejects(fetch(target, auth), {code:"EGRESS_BLOCKED"})
    await assert.rejects(fetch(route), {code:"EGRESS_BLOCKED"})
    await assert.rejects(fetch(route, {method:"POST", headers:{authorization:"Bearer incorrect"}}), {code:"EGRESS_BLOCKED"})
    assert.throws(() => new WebSocket("wss://gateway.example.test"), {code:"EGRESS_BLOCKED"})
    assert.equal(calls.length, 0)
    await fetch(route, auth)
    assert.equal(calls[0][1].redirect, "error")
    assert.equal(calls[0][1].tls.rejectUnauthorized, true)
    await fetch("http://127.0.0.1:8080/api")
    assert.equal(calls.length, 2)
    assert(!JSON.stringify(office.configuration()).includes("fake-test-key"))
    for (const raw of ["http://example.test", "https://u:p@example.test", "https://example.test/?x", "https://127.0.0.1"]) {
      process.env.OPENCODE_COMPANY_BASE_URL = raw
      assert.throws(office.initialize)
    }
    process.env.OPENCODE_COMPANY_BASE_URL = base
    delete process.env.OPENCODE_COMPANY_API_KEY
    assert.throws(office.initialize)
    delete process.env.OPENCODE_COMPANY_MODEL
    delete process.env.OPENCODE_COMPANY_BASE_URL
    office.initialize()
    await assert.rejects(fetch(route,auth), {code:"EGRESS_BLOCKED"})
  `,
    ],
    {
      cwd: import.meta.dir,
      encoding: "utf8",
      env: {
        ...process.env,
        OPENCODE_COMPANY_BASE_URL: "https://gateway.example.test:8443/v1/",
        OPENCODE_COMPANY_MODEL: "test",
        OPENCODE_COMPANY_API_KEY: "fake-test-key",
        OPENCODE_EGRESS_ALLOW: "other.example.test",
      },
    },
  )
  expect(result.stderr).toBe("")
  expect(result.status).toBe(0)
})
