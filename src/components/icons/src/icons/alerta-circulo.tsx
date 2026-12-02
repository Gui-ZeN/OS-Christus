import { createIcon } from "../create-icon"

/** Alerta */
export const AlertaCirculoIcon = createIcon("AlertaCirculoIcon", () => (
  <>
    <circle cx="12" cy="12" r="8.5" fill="none" strokeWidth="2.25" strokeLinecap="butt" strokeLinejoin="miter" style={{ stroke: "var(--sv-line, currentColor)", strokeOpacity: "var(--sv-line-opacity, 1)" }} />
    <path d="M12 7.5V13" fill="none" strokeWidth="2.25" strokeLinecap="butt" strokeLinejoin="miter" style={{ stroke: "var(--sv-line, currentColor)", strokeOpacity: "var(--sv-line-opacity, 1)" }} />
    <circle cx="12" cy="16.2" r="1.2" stroke="none" style={{ fill: "var(--sv-line, currentColor)", fillOpacity: "var(--sv-line-opacity, 1)" }} />
  </>
))

export default AlertaCirculoIcon
