import { expect, test } from "bun:test"
import { TextareaRenderable } from "@opentui/core"
import { DialogCompany } from "../../src/component/dialog-company"
import { renderLocal } from "../fixture/local"
import { until } from "../fixture/turn"

test("company setup never renders the access token", async () => {
  await using setup = await renderLocal({})
  setup.dialog.replace(() => <DialogCompany />)
  await until(async () => {
    await setup.renderOnce()
    return setup.renderer.currentFocusedEditor instanceof TextareaRenderable
  })
  await setup.mockInput.typeText("https://gateway.example.test/v1")
  setup.mockInput.pressEnter()
  await setup.renderOnce()
  expect(setup.captureCharFrame()).toContain("Company access token")
  await setup.mockInput.typeText("fake-token")
  await setup.renderOnce()
  expect(setup.captureCharFrame()).toContain("••••••••••")
  expect(setup.captureCharFrame()).not.toContain("fake-token")
})
