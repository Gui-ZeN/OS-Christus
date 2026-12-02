import { createIcon } from "../create-icon"

/** Aviso */
export const AvisoIcon = createIcon("AvisoIcon", () => (
  <>
    <path d="M12 4.6L19.7 19.2H4.3Z" fill="none" strokeWidth="2.25" strokeLinecap="butt" strokeLinejoin="miter" style={{ stroke: "var(--sv-line, currentColor)", strokeOpacity: "var(--sv-line-opacity, 1)" }} />
    <path d="M12 9.4V13.4" fill="none" strokeWidth="2.25" strokeLinecap="butt" strokeLinejoin="miter" style={{ stroke: "var(--sv-line, currentColor)", strokeOpacity: "var(--sv-line-opacity, 1)" }} />
    <circle cx="12" cy="15.9" r="1.2" stroke="none" style={{ fill: "var(--sv-line, currentColor)", fillOpacity: "var(--sv-line-opacity, 1)" }} />
  </>
))

export default AvisoIcon
