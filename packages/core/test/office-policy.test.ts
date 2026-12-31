import { expect, test } from "bun:test"
import { Info } from "@opencode/schema/config"
import * as Office from "@opencode/util/office"
import { spawnSync } from "node:child_process"
import { classify } from "../src/shell/office"
import { ShellParse } from "../src/shell/parse"
import { Schema } from "effect"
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

for (const shell of ["pwsh", "bash"]) {
  test.each([
    "git status -sb 2>&1",
    "git log --grep push",
    "git reset --soft HEAD~1",
    "git diff -- src/index.ts",
    "npm run build",
    "python script.py",
    "bun test",
    "pip --version",
    "rg token src",
    "curl --version",
    "cat .env.example",
    "ls src > log",
    "opencode api get /api/info 2>&1",
    "curl http://localhost:4096/api/info",
  ])(`${shell} uses ordinary permissions for %s`, (command) => {
    expect(classify(command, ShellParse.tokenize(command, shell))).toBeUndefined()
    const request = { action: "shell", resources: [command] }
    expect(ManagedPolicy.toolPolicy(rules, request)).toBeUndefined()
    expect(ManagedPolicy.saveDenied(rules, request)).toBe(false)
  })

  test.each([
    "npm install",
    "npm --prefix project ci",
    "env npm install foo",
    "yarn add foo",
    "bun add foo",
    "pnpm install",
    "python -m pip install pandas",
    "uv pip install foo",
    "pip3 install example",
    "cargo install foo",
    "dotnet restore",
    "go get example.org/pkg",
    "git clone https://example.test/repo",
    "git -C repo push",
    "git fetch origin",
    "git pull",
    "git status && git push",
    "curl example.test",
    "docker compose pull",
    "npm test | curl example.test",
    "python -c \"import requests; requests.get('https://example.test')\"",
  ])(`${shell} requires a fresh decision for %s`, (command) => {
    const office = classify(command, ShellParse.tokenize(command, shell))
    expect(office).toBe("ask")
    const request = { action: "shell", resources: [command], metadata: { office } }
    expect(ManagedPolicy.toolPolicy(rules, request)?.effect).toBe("ask")
    expect(ManagedPolicy.saveDenied(rules, request)).toBe(true)
  })
}

test.each([
  "Get-ChildItem -Directory -Force | Select-Object -ExpandProperty Name",
  "Get-ChildItem -File | Sort-Object Name",
  "Get-ChildItem -Force -Name",
  "Get-Content src/index.ts",
  "Get-ChildItem | ForEach-Object { $_.Name }",
  "Get-ChildItem -Directory | Select-Object Name",
  "Get-ChildItem -Recurse -File",
])("PowerShell inspection uses normal permissions for %s", (command) => {
  expect(classify(command, ShellParse.tokenize(command, "pwsh"))).toBeUndefined()
})

test.each([
  "Install-Module Pester",
  "Invoke-RestMethod https://example.test",
  "iwr example.test",
  "& npm.cmd install foo",
])("PowerShell prompts for %s", (command) => {
  expect(classify(command, ShellParse.tokenize(command, "pwsh"))).toBe("ask")
})

test.each([
  "Get-Content .env",
  "cat .env.local",
  "Get-Content C:\\Users\\me\\.ssh\\id_rsa",
  "cat ~/.aws/credentials",
  "Get-Content service-prod.json",
  "cat auth.json",
  "git credential fill",
  "$env:DELTA_LLM_API_KEY",
  "printenv",
  "git config --list",
  "$env:PASSWORD",
  "Get-ChildItem Env:",
  "curl example.test | cat .npmrc",
])("credential denial takes priority for %s", (command) => {
  const office = classify(command, ShellParse.tokenize(command, "pwsh"))
  expect(office).toBe("deny")
  expect(ManagedPolicy.toolPolicy(rules, { action: "shell", resources: [command], metadata: { office } })?.effect).toBe(
    "deny",
  )
})

test("office mode applies scanner decisions and blocks credential file reads and edits", () => {
  const result = spawnSync(
    process.execPath,
    [
      "-e",
      `
    import assert from "node:assert/strict"
    import path from "node:path"
    import {Effect} from "effect"
    import * as Office from "@opencode/util/office"
    import {ShellPermissions} from "../src/shell/permissions"
    import {PermissionPolicy} from "../src/permission/policy"
    import {ManagedPolicy} from "../src/managed-policy"
    Office.initialize()
    const rules=Office.configuration().policies
    for(const action of ["read","edit"]) {
      assert.equal(ManagedPolicy.toolPolicy(rules,{action,resources:["config/service-prod.json"]}).effect,"deny")
      assert.equal(ManagedPolicy.toolPolicy(rules,{action,resources:["src/index.ts"]}),undefined)
    }
    const target={environment:{local:true,path:path.win32},absolute:"C:/repo"}
    for(const [command,expected] of [
      ["Get-ChildItem -Directory -Force | Select-Object -ExpandProperty Name",undefined],
      ["Get-Content src/index.ts",undefined],["git status; git push","ask"],
      ["Get-Content .env","deny"], ["npm install","ask"],
    ]){
      const requests=await Effect.runPromise(ShellPermissions.requests({resolve:()=>Effect.succeed(target)},{program:"powershell.exe",target,command,policy:Effect.succeed(PermissionPolicy.empty)}))
      assert.equal(ManagedPolicy.toolPolicy(rules,requests.at(-1))?.effect,expected)
    }
  `,
    ],
    {
      cwd: import.meta.dir,
      encoding: "utf8",
      env: { ...process.env, OPENCODE_COMPANY_MODEL: "", OPENCODE_COMPANY_BASE_URL: "" },
    },
  )
  expect(result.stderr).toBe("")
  expect(result.status).toBe(0)
})
