import { createIcon } from "../create-icon"

/** Hora */
export const RelogioIcon = createIcon("RelogioIcon", () => (
  <>
    <circle cx="12" cy="12" r="8.5" fill="none" strokeWidth="2.25" strokeLinecap="butt" strokeLinejoin="miter" style={{ stroke: "var(--sv-line, currentColor)", strokeOpacity: "var(--sv-line-opacity, 1)" }} />
    <path d="M12 7V12H15.5" fill="none" strokeWidth="2.25" strokeLinecap="butt" strokeLinejoin="miter" style={{ stroke: "var(--sv-line, currentColor)", strokeOpacity: "var(--sv-line-opacity, 1)" }} />
  </>
))

export default RelogioIcon
