import { createIcon } from "../create-icon"

/** Concluída */
export const OkCirculoIcon = createIcon("OkCirculoIcon", () => (
  <>
    <circle cx="12" cy="12" r="8.5" fill="none" strokeWidth="2.25" strokeLinecap="butt" strokeLinejoin="miter" style={{ stroke: "var(--sv-line, currentColor)", strokeOpacity: "var(--sv-line-opacity, 1)" }} />
    <path d="M8 12.3L10.8 15.1L16.2 9.7" fill="none" strokeWidth="2.25" strokeLinecap="butt" strokeLinejoin="miter" style={{ stroke: "var(--sv-line, currentColor)", strokeOpacity: "var(--sv-line-opacity, 1)" }} />
  </>
))

export default OkCirculoIcon
