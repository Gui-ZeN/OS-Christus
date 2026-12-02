import { createIcon } from "../create-icon"

/** Fechar */
export const FecharIcon = createIcon("FecharIcon", () => (
  <>
    <path d="M6 6L18 18" fill="none" strokeWidth="2.25" strokeLinecap="butt" strokeLinejoin="miter" style={{ stroke: "var(--sv-line, currentColor)", strokeOpacity: "var(--sv-line-opacity, 1)" }} />
    <path d="M18 6L6 18" fill="none" strokeWidth="2.25" strokeLinecap="butt" strokeLinejoin="miter" style={{ stroke: "var(--sv-line, currentColor)", strokeOpacity: "var(--sv-line-opacity, 1)" }} />
  </>
))

export default FecharIcon
