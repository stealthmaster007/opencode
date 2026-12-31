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
    const diagnostic = "opencode api get /api/info 2>&1"
    assert.equal(office.diagnostic(diagnostic), undefined)
    office.registerCLI(["/private/bun", "/private/cli.ts"])
    assert.deepEqual(office.diagnostic(diagnostic), {
      program: "/private/bun",
      args: ["/private/cli.ts", "api", "get", "/api/info"],
    })
    assert.equal(office.diagnostic(diagnostic + " && git push"), undefined)
    office.registerCLI(["C:/Private CLI/opencode.exe"])
    assert.deepEqual(office.diagnostic(diagnostic), {
      program: "C:/Private CLI/opencode.exe",
      args: ["api", "get", "/api/info"],
    })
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

test("company discovery, credential persistence, rollback and session-only mode", () => {
  const result = spawnSync(
    process.execPath,
    [
      "-e",
      `
    import assert from "node:assert/strict"
    delete process.env.OPENCODE_COMPANY_BASE_URL
    delete process.env.OPENCODE_COMPANY_MODEL
    delete process.env.OPENCODE_COMPANY_API_KEY
    let status = 200
    let sent = 0
    globalThis.fetch = async (request, init) => {
      sent++
      assert.equal(request.url,"https://gateway.example.test/v1/models")
      assert.equal(request.method,"GET")
      assert.equal(request.headers.get("authorization"),"Bearer fake-token")
      assert.equal(init.redirect,"error")
      assert.equal(init.tls.rejectUnauthorized,true)
      return Response.json({data:[
        {id:"z",context_length:131072},{id:"a"},{id:"a",limit:{context:4096}},
        {id:"z",context_window:65536},{id:"z"},{id:"b",max_model_len:8192},
        {id:"c",context_length:0,context_window:-1,max_output_tokens:128},
        {id:"d",max_context_length:32768},{id:"e",context_length:1.5},
        {id:"bad id"},null,{}
      ]}, {status})
    }
    await import("./egress-install.ts")
    const office = await import("./office.ts")
    const baseURL = "https://gateway.example.test/v1"
    const input = {baseURL,model:"z",token:"fake-token"}
    for(const bad of ["http://gateway.example.test","https://metadata.google.internal","https://a:b@example.test","https://127.0.0.1"]) {
      await assert.rejects(office.discover(bad,input.token))
    }
    await assert.rejects(fetch(baseURL+"/models"),{code:"EGRESS_BLOCKED"})
    assert.equal(sent,0)
    const models = await office.discover(baseURL+"/",input.token)
    assert.deepEqual(models,[
      {id:"a",context:4096},{id:"b",context:8192},{id:"c"},{id:"d",context:32768},{id:"e"},{id:"z",context:65536}
    ])
    assert.equal(sent,1)
    input.context=models.find(item=>item.id===input.model).context
    status=404
    assert.deepEqual(await office.discover(baseURL,input.token),[])
    status=401
    await assert.rejects(office.discover(baseURL,input.token),/refused/)
    let saved
    const store = { get:async()=>saved, set:async item=>{saved=item.value} }
    assert.equal(await office.connect(input,async()=>assert.equal(process.env.OPENCODE_COMPANY_MODEL,"z"),store),true)
    assert(!JSON.stringify(office.configuration()).includes(input.token))
    assert.equal(process.env.OPENCODE_COMPANY_CONTEXT,"65536")
    assert.equal(office.configuration().providers.company.models.z.limit.context,65536)
    office.initialize()
    assert.equal(office.current().context,65536)
    for(const name of ["BASE_URL","MODEL","API_KEY","CONTEXT"]) delete process.env["OPENCODE_COMPANY_"+name]
    office.initialize()
    await office.restore(store)
    assert.equal(office.current().model,"z")
    assert.equal(process.env.OPENCODE_COMPANY_API_KEY,input.token)
    assert.equal(office.current().context,65536)
    await assert.rejects(office.connect({...input,model:"other",context:2048},async()=>{throw Error()},store))
    assert.equal(office.current().model,"z")
    assert.equal(process.env.OPENCODE_COMPANY_MODEL,"z")
    assert.equal(process.env.OPENCODE_COMPANY_CONTEXT,"65536")
    assert.equal(await office.connect({...input,model:"temporary",context:undefined},async()=>{}, {set:async()=>{throw Error()}}),false)
    assert.equal(office.current().model,"temporary")
    assert.equal(process.env.OPENCODE_COMPANY_CONTEXT,undefined)
    assert.equal(JSON.parse(saved).model,"z")
  `,
    ],
    { cwd: import.meta.dir, encoding: "utf8" },
  )
  expect(result.stderr).toBe("")
  expect(result.status).toBe(0)
})

test.if(process.platform === "win32")("Windows credential store round-trips a test connection", async () => {
  const credential = { service: "opencode.private.test", name: crypto.randomUUID() }
  const value = JSON.stringify({ baseURL: "https://gateway.example.test/v1", model: "example", token: "test-only" })
  await Bun.secrets.set({ ...credential, value })
  try {
    expect(await Bun.secrets.get(credential)).toBe(value)
  } finally {
    await Bun.secrets.delete(credential)
  }
})

test("environment token references survive restart and rotation without persisting the value", () => {
  const result = spawnSync(
    process.execPath,
    [
      "-e",
      `
    import assert from "node:assert/strict"
    const office = await import("./office.ts")
    const reset = () => {
      for (const name of ["MODEL","BASE_URL","API_KEY","TOKEN_ENV","CONTEXT"]) delete process.env["OPENCODE_COMPANY_"+name]
      office.initialize()
    }
    reset()
    const input = {baseURL:"https://gateway.example.test/v1", model:"team", tokenEnv:"TEST_OFFICE_ACCESS_KEY"}
    let saved
    const store = {get:async()=>saved,set:async item=>{saved=item.value}}
    delete process.env.TEST_OFFICE_ACCESS_KEY
    assert.throws(()=>office.resolveToken(input),/missing/)
    assert.throws(()=>office.resolveToken({tokenEnv:"$env:NAME"}),/variable name/)
    process.env.TEST_OFFICE_ACCESS_KEY="synthetic-one"
    await office.connect(input,async()=>{},store)
    assert.equal(office.isTokenVariable("test_office_access_key"),true)
    assert.equal(process.env.OPENCODE_COMPANY_API_KEY,"synthetic-one")
    assert.equal(JSON.parse(saved).tokenEnv,input.tokenEnv)
    assert(!saved.includes("synthetic-one"))
    assert.throws(()=>office.resolveToken({tokenEnv:office.keyName}),/missing/)
    office.initialize()
    assert(office.isTokenVariable(input.tokenEnv))
    reset()
    process.env.TEST_OFFICE_ACCESS_KEY="synthetic-two"
    await office.restore(store)
    assert.equal(process.env.OPENCODE_COMPANY_API_KEY,"synthetic-two")
    reset()
    delete process.env.TEST_OFFICE_ACCESS_KEY
    await office.restore(store)
    assert.equal(office.current(),undefined)
    assert.equal(process.env.OPENCODE_COMPANY_API_KEY,undefined)
  `,
    ],
    { cwd: import.meta.dir, encoding: "utf8" },
  )
  expect(result.stderr).toBe("")
  expect(result.status).toBe(0)
})
