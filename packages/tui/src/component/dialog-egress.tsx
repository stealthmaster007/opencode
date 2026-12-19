import { Egress } from "@opencode/util/egress"
import { DialogPrompt } from "../ui/dialog-prompt"
import { useDialog } from "../ui/dialog"
import { DialogSelect } from "../ui/dialog-select"
import { useToast } from "../ui/toast"
import { createSignal } from "solid-js"

export function DialogEgress(props: { onClose?: () => void }) {
  const dialog = useDialog()
  const toast = useToast()
  const [hosts, setHosts] = createSignal(Egress.listUserHosts())

  function close() {
    if (props.onClose) return props.onClose()
    dialog.clear()
  }

  function show() {
    dialog.replace(() => <DialogEgress onClose={props.onClose} />)
  }

  function add() {
    dialog.replace(() => (
      <DialogPrompt
        title="Allow provider host"
        subtitle="Only this host (or its subdomains when using *.domain) will be allowed to connect."
        placeholder="api.example.com or *.example.com"
        description={() => (
          <text>Use a hostname or IP address; cloud metadata hosts and the global wildcard are blocked.</text>
        )}
        onCancel={show}
        onConfirm={(value) => {
          try {
            Egress.allowHost(value)
            show()
          } catch (error) {
            toast.error(error)
          }
        }}
      />
    ))
  }

  function remove(host: string) {
    try {
      if (!Egress.removeHost(host)) return toast.error(`Could not find ${host} in your allowlist`)
      setHosts(Egress.listUserHosts())
    } catch (error) {
      toast.error(error)
    }
  }

  return (
    <DialogSelect
      title="Network access"
      description="Local and private hosts are allowed. Public hosts must be added here; cloud metadata is always blocked."
      renderFilter={false}
      options={hosts().map((host) => ({ title: host, value: host }))}
      emptyView={<text>No provider hosts are allowlisted. Add one to connect to a hosted model.</text>}
      onCancel={close}
      actions={[
        {
          command: "egress.allowlist.add",
          title: "add host",
          bind: "a",
          selection: "none",
          onTrigger: add,
        },
        {
          command: "egress.allowlist.remove",
          title: "remove host",
          bind: "d",
          disabled: hosts().length === 0,
          onTrigger: (option) => remove(option.value),
        },
      ]}
    />
  )
}