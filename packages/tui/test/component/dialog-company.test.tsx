import * as Office from "@opencode/util/office"
import { expect, spyOn, test } from "bun:test"
import { TextareaRenderable } from "@opentui/core"
import { DialogCompany } from "../../src/component/dialog-company"
import { renderLocal } from "../fixture/local"
import { until } from "../fixture/turn"

test.each(["light", "dark"] as const)("company setup uses readable %s text and masks the token", async (mode) => {
  await using setup = await renderLocal({ mode })
  setup.dialog.replace(() => <DialogCompany />)
  await until(async () => {
    await setup.renderOnce()
    return setup.renderer.currentFocusedEditor instanceof TextareaRenderable
  })
  await setup.mockInput.typeText("https://gateway.example.test/v1")
  setup.mockInput.pressEnter()
  await setup.renderOnce()
  expect(setup.captureCharFrame()).toContain("Company access token")
  const spans = setup.captureSpans().lines.flatMap((line) => line.spans)
  const title = spans.find((span) => span.text.includes("Company access token"))
  const hint = spans.find((span) => span.text.includes("Paste the token"))
  expect(hint).toBeDefined()
  expect(hint?.fg.buffer).toEqual(title?.fg.buffer)
  await setup.mockInput.typeText("fake-token")
  await setup.renderOnce()
  expect(setup.captureCharFrame()).toContain("••••••••••")
  expect(setup.captureCharFrame()).not.toContain("fake-token")
})

test("company model picker shows discovered windows without guessing missing values", async () => {
  await using setup = await renderLocal({})
  const original = process.env.DELTA_LLM_API_KEY
  process.env.DELTA_LLM_API_KEY = "synthetic-token"
  const discover = spyOn(Office, "discover").mockResolvedValue([{ id: "alpha", context: 131072 }, { id: "beta" }])
  try {
    setup.dialog.replace(() => <DialogCompany />)
    await until(async () => {
      await setup.renderOnce()
      return setup.renderer.currentFocusedEditor instanceof TextareaRenderable
    })
    await setup.mockInput.typeText("https://gateway.example.test/v1")
    setup.mockInput.pressEnter()
    await setup.renderOnce()
    setup.mockInput.pressKey("e", { ctrl: true })
    await setup.renderOnce()
    expect(setup.captureCharFrame()).toContain("Token environment variable")
    expect(setup.captureCharFrame()).toContain("DELTA_LLM_API_KEY")
    expect(setup.captureCharFrame()).not.toContain("synthetic-token")
    setup.mockInput.pressEnter()
    await until(async () => {
      await setup.renderOnce()
      return setup.captureCharFrame().includes("Select company model")
    })
    expect(discover).toHaveBeenCalledTimes(1)
    expect(discover.mock.calls[0]?.[1]).toBe("synthetic-token")
    const frame = setup.captureCharFrame()
    expect(frame).toContain("alpha")
    expect(frame).toContain("beta")
    expect(frame).toContain("131,072 context tokens")
    expect(frame).not.toContain("fake-token")
  } finally {
    discover.mockRestore()
    if (original === undefined) delete process.env.DELTA_LLM_API_KEY
    else process.env.DELTA_LLM_API_KEY = original
  }
})
