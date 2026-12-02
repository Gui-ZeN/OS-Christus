import { createIcon } from "../create-icon"

/** Buscar */
export const BuscarIcon = createIcon("BuscarIcon", () => (
  <>
    <circle cx="10.5" cy="10.5" r="6.5" fill="none" strokeWidth="2.25" strokeLinecap="butt" strokeLinejoin="miter" style={{ stroke: "var(--sv-line, currentColor)", strokeOpacity: "var(--sv-line-opacity, 1)" }} />
    <path d="M15.2 15.2L20.4 20.4" fill="none" strokeWidth="2.25" strokeLinecap="butt" strokeLinejoin="miter" style={{ stroke: "var(--sv-line, currentColor)", strokeOpacity: "var(--sv-line-opacity, 1)" }} />
  </>
))

export default BuscarIcon
