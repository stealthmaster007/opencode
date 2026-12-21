import { expect, test } from "bun:test"
import { Info } from "@opencode/schema/config"
import * as Office from "@opencode/util/office"
import { Schema } from "effect"
import { ManagedPolicy } from "../src/managed-policy"

const config = Schema.decodeUnknownSync(Info)(
  Office.configuration({ baseURL: "https://company.example/v1", model: "team", requestsPerMinute: 30 }),
)
const rules = config.policies ?? []

test("office model, sharing and background services", () => {
  expect(config.providers?.company?.settings?.requestsPerMinute).toBe(30)
  expect(config.share).toBe("disabled")
  expect(String(config.model?.providerID)).toBe("company")
  expect(String(config.model?.model)).toBe("team")
  expect(Object.keys(config.providers ?? {})).toEqual(["company"])
  expect(ManagedPolicy.decision(rules, "provider.use", "company")).toBe("allow")
  expect(ManagedPolicy.decision(rules, "provider.use", "openai")).toBe("deny")
  for (const action of ["mcp.use", "plugin.use", "websearch.use", "experimental.server.pair"] as const)
    expect(ManagedPolicy.decision(rules, action, "anything")).toBe("deny")
})

test.each(["pwd", "pip --version", "ls -la", "git status", "git diff --stat", "Get-Location"])(
  "no extra prompt for %s",
  (command) => {
    expect(Office.routineCommand(command)).toBe(true)
    expect(ManagedPolicy.toolPolicy(rules, { action: "shell", resources: [command] })).toBeUndefined()
  },
)

test.each([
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
