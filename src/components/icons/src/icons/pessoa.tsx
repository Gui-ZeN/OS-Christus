import { createIcon } from "../create-icon"

/** Responsável */
export const PessoaIcon = createIcon("PessoaIcon", () => (
  <>
    <circle cx="12" cy="8" r="3.75" fill="none" strokeWidth="2.25" strokeLinecap="butt" strokeLinejoin="miter" style={{ stroke: "var(--sv-line, currentColor)", strokeOpacity: "var(--sv-line-opacity, 1)" }} />
    <path d="M4.5 20.5V19A4.5 4.5 0 0 1 9 14.5H15A4.5 4.5 0 0 1 19.5 19V20.5" fill="none" strokeWidth="2.25" strokeLinecap="butt" strokeLinejoin="miter" style={{ stroke: "var(--sv-line, currentColor)", strokeOpacity: "var(--sv-line-opacity, 1)" }} />
  </>
))

export default PessoaIcon
