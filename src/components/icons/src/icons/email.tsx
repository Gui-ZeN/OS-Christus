import { createIcon } from "../create-icon"

/** E-mail */
export const EmailIcon = createIcon("EmailIcon", () => (
  <>
    <rect x="3.5" y="5.5" width="17" height="13" rx="1" fill="none" strokeWidth="2.25" strokeLinecap="butt" strokeLinejoin="miter" style={{ stroke: "var(--sv-line, currentColor)", strokeOpacity: "var(--sv-line-opacity, 1)" }} />
    <path d="M3.5 7L12 13L20.5 7" fill="none" strokeWidth="2.25" strokeLinecap="butt" strokeLinejoin="miter" style={{ stroke: "var(--sv-line, currentColor)", strokeOpacity: "var(--sv-line-opacity, 1)" }} />
  </>
))

export default EmailIcon
