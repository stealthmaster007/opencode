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
      description="Only authenticated company chat requests are enabled. Approved shell commands use the computer's network."
      renderFilter={false}
      options={company ? [{ title: company.baseURL, value: company.model, description: company.model }] : []}
      emptyView={
        <text>
          Set OPENCODE_COMPANY_BASE_URL, OPENCODE_COMPANY_MODEL and OPENCODE_COMPANY_API_KEY before starting OpenCode.
        </text>
      }
      onCancel={close}
      onSelect={close}
    />
  )
}
