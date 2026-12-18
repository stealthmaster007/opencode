// Imported first by process entry points, so the guard is in place before any module can open a connection.
import { Egress } from "./egress.js"

Egress.install()
