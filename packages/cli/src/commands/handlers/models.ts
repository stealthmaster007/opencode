import * as Office from "@opencode/util/office"
import { OpenCode } from "@opencode/client"
import { Service } from "@opencode/client/effect/service"
import { Effect, Schedule } from "effect"
import { EOL } from "node:os"
import { Commands } from "../commands"
import { Runtime } from "../../framework/runtime"
import { ServerConnection } from "../../services/server-connection"
import { waitForPlugins } from "../../services/plugin-startup"

export default Runtime.handler(
  Commands.commands.models,
  Effect.fn("cli.models")(function* () {
    const server = yield* ServerConnection.resolve()
    const client = OpenCode.make({
      baseUrl: server.endpoint.url,
      headers: Service.headers(server.endpoint),
    })
    yield* waitForPlugins(client, process.cwd())
    // Plugin startup can finish before the company model reaches the catalog on a cold boot.
    const company = Office.current()
    const list = Effect.promise(() => client.model.list({ location: { directory: process.cwd() } }))
    const response = yield* company
      ? list.pipe(
          Effect.repeat({
            until: ({ data }) =>
              data.length === 1 && data[0].providerID === "company" && data[0].id === company.model,
            schedule: Schedule.spaced("250 millis").pipe(Schedule.upTo({ duration: "30 seconds" })),
          }),
        )
      : list
    const models = response.data
      .map((model) => `${model.providerID}/${model.id}`)
      .toSorted((a, b) => a.localeCompare(b))
    if (company && (models.length !== 1 || models[0] !== "company/" + company.model))
      return yield* Effect.fail(new Error("The configured company model is unavailable. Check your company settings."))
    if (models.length > 0) process.stdout.write(models.join(EOL) + EOL)
  }),
)
