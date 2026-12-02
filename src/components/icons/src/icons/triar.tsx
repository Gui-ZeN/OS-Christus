import { createIcon } from "../create-icon"

/** Triar */
export const TriarIcon = createIcon("TriarIcon", () => (
  <>
    <rect x="5" y="5.5" width="14" height="15" rx="1" fill="none" strokeWidth="2.25" strokeLinecap="butt" strokeLinejoin="miter" style={{ stroke: "var(--sv-line, currentColor)", strokeOpacity: "var(--sv-line-opacity, 1)" }} />
    <rect x="8.5" y="3.5" width="7" height="3.5" rx="0.5" fill="none" strokeWidth="2.25" strokeLinecap="butt" strokeLinejoin="miter" style={{ stroke: "var(--sv-line, currentColor)", strokeOpacity: "var(--sv-line-opacity, 1)" }} />
    <path d="M8.8 13.2L11 15.4L15.2 11.2" fill="none" strokeWidth="2.25" strokeLinecap="butt" strokeLinejoin="miter" style={{ stroke: "var(--sv-line, currentColor)", strokeOpacity: "var(--sv-line-opacity, 1)" }} />
  </>
))

export default TriarIcon
