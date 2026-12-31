import { decodePasteBytes } from "@opentui/core"
import { useKeyboard, usePaste } from "@opentui/solid"
import * as Office from "@opencode/util/office"
import { createSignal, Match, onCleanup, Switch } from "solid-js"
import { useClient } from "../context/client"
import { useTheme } from "../context/theme"
import { Keymap } from "../context/keymap"
import { DialogHeader, DialogLayout, useDialog } from "../ui/dialog"
import { DialogAlert } from "../ui/dialog-alert"
import { DialogPrompt } from "../ui/dialog-prompt"
import { DialogSelect } from "../ui/dialog-select"
import { useToast } from "../ui/toast"

// Keep the token out of renderable text, editor undo history and selections.
function Token(props: { url: string; submit: (value: Office.Access, manual?: boolean) => void }) {
  const theme = useTheme().surface("dialog")
  const [variable, setVariable] = createSignal(false)
  const [name, setName] = createSignal("")
  let value = ""
  const [length, setLength] = createSignal(0)
  function update(next: string) {
    value = next
    setLength(value.length)
    setName(variable() ? value : "")
  }
  onCleanup(() => {
    value = ""
  })
  usePaste((event) => {
    event.preventDefault()
    update(value + decodePasteBytes(event.bytes).trim())
  })
  useKeyboard((event) => {
    if (event.ctrl && event.name === "u") update("")
    else if (event.name === "backspace") update(value.slice(0, -1))
    else if (!event.ctrl && !event.meta && /^[!-~]$/.test(event.sequence)) update(value + event.sequence)
    else return
    event.preventDefault()
  })
  const submit = (manual = false) => {
    if (value) props.submit(variable() ? { tokenEnv: value } : { token: value }, manual)
  }
  Keymap.createLayer(() => ({
    mode: "modal",
    commands: [
      { bind: "return", title: "Discover models", group: "Dialog", run: () => submit() },
      {
        bind: "ctrl+e",
        title: "Toggle token source",
        group: "Dialog",
        run: () => {
          setVariable(!variable())
          update(variable() ? Office.defaultTokenEnv : "")
        },
      },
      {
        bind: "ctrl+g",
        title: "Enter model ID",
        group: "Dialog",
        run: () => {
          submit(true)
        },
      },
    ],
  }))
  return (
    <DialogLayout header={<DialogHeader title={variable() ? "Token environment variable" : "Company access token"} />}>
      <text fg={theme.text.base}>{props.url}</text>
      <text fg={theme.text.base}>
        {variable()
          ? name() || "Variable name only, e.g. COMPANY_API_TOKEN"
          : length()
            ? "•".repeat(Math.min(length(), 48))
            : "Paste the token without the Bearer prefix"}
      </text>
      <text fg={theme.text.base}>
        {variable() ? "Ctrl+E to paste a token instead" : "Ctrl+E to use an environment variable"}
      </text>
      <text fg={theme.text.base}>Enter to list models · Ctrl+G for manual ID · Ctrl+U to clear</text>
    </DialogLayout>
  )
}

export function DialogCompany() {
  const theme = useTheme().surface("dialog")
  const dialog = useDialog()
  const client = useClient()
  const toast = useToast()
  const current = Office.current()
  if (Office.managed())
    return (
      <DialogAlert
        title="Company connection"
        message="Your company settings come from the environment. Remove these settings and relaunch to use /connect."
      />
    )
  const [step, setStep] = createSignal<"url" | "token" | "loading" | "models" | "manual" | "saving">("url")
  const cancel = new AbortController()
  let url = current?.baseURL ?? ""
  let access: Office.Access = { token: "" }
  let models: Office.DiscoveredModel[] = []
  onCleanup(() => {
    cancel.abort()
    access = { token: "" }
  })
  function address(value: string) {
    try {
      url = Office.baseURL(value)
      setStep("token")
    } catch (error) {
      toast.error(error)
    }
  }
  async function discover(value: Office.Access, manual = false) {
    try {
      const token = Office.resolveToken(value)
      access = value
      if (manual) return setStep("manual")
      setStep("loading")
      models = await Office.discover(url, token, cancel.signal)
      if (!cancel.signal.aborted) setStep(models.length ? "models" : "manual")
    } catch (error) {
      if (cancel.signal.aborted) return
      toast.error(error)
      setStep("token")
    }
  }
  async function save(model: string) {
    if (step() === "saving" || cancel.signal.aborted) return
    if (!client.restart) return toast.error(new Error("Restart support is unavailable in this client."))
    setStep("saving")
    try {
      const context = models.find((item) => item.id === model)?.context
      const saved = await Office.connect({ baseURL: url, ...access, model, context }, client.restart)
      if (!cancel.signal.aborted) dialog.clear()
      toast.show(
        saved
          ? { variant: "success", message: "Company connection saved. Local server restarted." }
          : {
              variant: "warning",
              message:
                "Connected for this session only. Secure storage unavailable. Previous settings may return on launch.",
            },
      )
    } catch (error) {
      if (cancel.signal.aborted) return
      toast.error(error)
      setStep("manual")
    }
  }
  return (
    <Switch>
      <Match when={step() === "url"}>
        <DialogPrompt
          title="Company OpenAI-compatible API"
          placeholder="https://gateway.example.com/v1"
          value={url}
          description={() => (
            <text fg={theme.text.base}>
              Enter the HTTPS base URL including any API prefix. Use only your trusted company gateway.
            </text>
          )}
          onConfirm={address}
        />
      </Match>
      <Match when={step() === "token"}>
        <Token url={url} submit={discover} />
      </Match>
      <Match when={step() === "models"}>
        <DialogSelect
          title="Select company model"
          placeholder="Filter models"
          options={[
            ...models.map(({ id, context }) => ({
              title: id,
              value: id,
              description: context ? context.toLocaleString() + " context tokens" : undefined,
            })),
            { title: "Enter model ID manually", value: "" },
          ]}
          onSelect={(item) => (item.value ? void save(item.value) : setStep("manual"))}
          footer={<text fg={theme.text.base}>Selection saves the connection and restarts the local server.</text>}
        />
      </Match>
      <Match when={step() === "manual"}>
        <DialogPrompt
          title="Company model ID"
          value={current?.baseURL === url ? current.model : ""}
          description={() => (
            <text fg={theme.text.base}>
              Enter the exact Chat Completions model ID. Submit to save and restart the local server.
            </text>
          )}
          onConfirm={save}
        />
      </Match>
      <Match when={true}>
        <DialogLayout header={<DialogHeader title="Company connection" />}>
          <text fg={theme.text.base}>
            {step() === "loading" ? "Requesting model list…" : "Restarting local server…"}
          </text>
        </DialogLayout>
      </Match>
    </Switch>
  )
}
