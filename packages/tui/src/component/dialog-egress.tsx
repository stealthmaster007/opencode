import * as Office from "@opencode/util/office"
import { useDialog } from "../ui/dialog"
import { DialogSelect } from "../ui/dialog-select"

export function DialogEgress(props: { onClose?: () => void }) {
  const dialog = useDialog()
  const company = Office.current()
  const close = () => (props.onClose ? props.onClose() : dialog.clear())
  return (
    <DialogSelect
      title="Company network access"
      description="Only authenticated company chat and model discovery are enabled. Approved shell commands use the computer's network."
      renderFilter={false}
      options={company ? [{ title: company.baseURL, value: company.model, description: company.model }] : []}
      emptyView={
        <text>
          Run /connect to enter your company HTTPS endpoint and access token.
        </text>
      }
      onCancel={close}
      onSelect={close}
    />
  )
}
