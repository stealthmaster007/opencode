// Imported first, before loading any services or plugins.
import { Egress } from "./egress.js"
import * as Office from "./office.js"

Office.initialize()
Egress.install()
