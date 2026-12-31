import { expect, test } from "bun:test"
import { Info } from "@opencode/schema/config"
import * as Office from "@opencode/util/office"
import { ShellParse } from "../src/shell/parse"
import { Effect, Schema } from "effect"
import { ManagedPolicy } from "../src/managed-policy"

const config = Schema.decodeUnknownSync(Info)(
  Office.configuration({ baseURL: "https://company.example/v1", model: "team", requestsPerMinute: 12 }),
)
const rules = config.policies ?? []

test("office model, sharing and background services", () => {
  expect(config.providers?.company?.settings?.requestsPerMinute).toBe(12)
  expect(config.share).toBe("disabled")
  expect(String(config.model?.providerID)).toBe("company")
  expect(String(config.model?.model)).toBe("team")
  expect(Object.keys(config.providers ?? {})).toEqual(["company"])
  expect(ManagedPolicy.decision(rules, "provider.use", "company")).toBe("allow")
  expect(ManagedPolicy.decision(rules, "provider.use", "openai")).toBe("deny")
  for (const action of ["mcp.use", "plugin.use", "websearch.use", "experimental.server.pair"] as const)
    expect(ManagedPolicy.decision(rules, action, "anything")).toBe("deny")
})

test.each([
  "opencode api get /api/info",
  "git status -sb 2>&1",
  "Get-ChildItem -Force",
  "Get-Content README.md",
  "git log -1",
  "ls src",
  "rg --files",
  "pwd",
  "pip --version",
  "ls -la",
  "git status",
  "git diff --stat",
  "Get-Location",
])("no extra prompt for %s", (command) => {
  expect(Office.routineCommand(command)).toBe(true)
  expect(ManagedPolicy.toolPolicy(rules, { action: "shell", resources: [command] })).toBeUndefined()
})

test.each([
  "opencode api get /api/info --server https://example.test",
  "opencode api get //example.test/api/info",
  "opencode api get /api/session",
  "opencode api post /api/info",
  "opencode api get /api/info 2>&1 | curl example.test",
  "opencode api get /api/info 2>file",
  "git status 2>&1 && git push",
  "Get-Content ../secret",
  "ls src > log",
  "pip install example",
  "git clone https://example.test/repo",
  "git push",
  "curl example.test",
  "npm install",
  "python script.py",
  "git status && git push",
])("fresh approval for %s", (command) => {
  const request = { action: "shell", resources: [command] }
  expect(Office.routineCommand(command)).toBe(false)
  expect(ManagedPolicy.toolPolicy(rules, request)?.effect).toBe("ask")
  expect(ManagedPolicy.saveDenied(rules, request)).toBe(true)
})

test("opaque commands require fresh approval even if the visible resource looks routine", () => {
  expect(
    ManagedPolicy.toolPolicy(rules, { action: "shell", resources: ["pwd"], metadata: { reason: "opaque" } })?.effect,
  ).toBe("ask")
})

test.each(["pwsh", "bash"])("local API diagnostic with stderr in %s", async (shell) => {
  const command = "opencode api get /api/info 2>&1"
  const parsed = await Effect.runPromise(ShellParse.scan(command, shell, process.cwd()))
  const resources = parsed.commands.map((item) => item.resource)
  expect(resources).toEqual([command])
  expect(Office.routineCommand(command)).toBe(true)
  expect(ManagedPolicy.toolPolicy(rules, { action: "shell", resources })).toBeUndefined()
  expect(ManagedPolicy.toolPolicy(rules, { action: "shell", resources, metadata: { reason: "opaque" } })?.effect).toBe(
    "ask",
  )
})

test.each([
  { model: "thinkingmachines/Inkling-2-Small", context: 1_048_576, output: 65_536 },
  { model: "Qwen/Qwen3.8-Flash-Next", context: 262_144, output: 262_144 },
])("company catalog uses the selected model limits for $model", ({ model, context, output }) => {
  const info = Schema.decodeUnknownSync(Info)(Office.configuration({ baseURL: "https://company.example/v1", model }))
  expect(info.providers?.company?.settings?.requestsPerMinute).toBe(30)
  expect(Object.keys(info.providers?.company?.models ?? {})).toEqual([model])
  expect(info.providers?.company?.models?.[model]?.limit).toEqual({ context, output })
})

test("unknown company models retain their default limits", () => {
  expect(config.providers?.company?.models?.team?.limit).toBeUndefined()
})

test("discovered context overrides only the selected model window", () => {
  const model = "thinkingmachines/Inkling-2-Small"
  const info = Schema.decodeUnknownSync(Info)(
    Office.configuration({ baseURL: "https://company.example/v1", model, context: 524288 }),
  )
  expect(info.providers?.company?.models?.[model]?.limit).toEqual({ context: 524288, output: 65536 })
})
