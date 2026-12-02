import { createIcon } from "../create-icon"

/** Equipe */
export const PessoasIcon = createIcon("PessoasIcon", () => (
  <>
    <circle cx="9" cy="8" r="3.25" fill="none" strokeWidth="2.25" strokeLinecap="butt" strokeLinejoin="miter" style={{ stroke: "var(--sv-line, currentColor)", strokeOpacity: "var(--sv-line-opacity, 1)" }} />
    <path d="M3.5 20V18.5A4 4 0 0 1 7.5 14.5H10.5A4 4 0 0 1 14.5 18.5V20" fill="none" strokeWidth="2.25" strokeLinecap="butt" strokeLinejoin="miter" style={{ stroke: "var(--sv-line, currentColor)", strokeOpacity: "var(--sv-line-opacity, 1)" }} />
    <path d="M15.5 4.9A3.25 3.25 0 0 1 15.5 11.1" fill="none" strokeWidth="2.25" strokeLinecap="butt" strokeLinejoin="miter" style={{ stroke: "var(--sv-line, currentColor)", strokeOpacity: "var(--sv-line-opacity, 1)" }} />
    <path d="M17 14.5A3.5 3.5 0 0 1 20.5 18V20" fill="none" strokeWidth="2.25" strokeLinecap="butt" strokeLinejoin="miter" style={{ stroke: "var(--sv-line, currentColor)", strokeOpacity: "var(--sv-line-opacity, 1)" }} />
  </>
))

export default PessoasIcon
