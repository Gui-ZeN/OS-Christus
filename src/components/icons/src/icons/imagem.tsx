import { createIcon } from "../create-icon"

/** Foto */
export const ImagemIcon = createIcon("ImagemIcon", () => (
  <>
    <rect x="3.5" y="4.5" width="17" height="15" rx="1" fill="none" strokeWidth="2.25" strokeLinecap="butt" strokeLinejoin="miter" style={{ stroke: "var(--sv-line, currentColor)", strokeOpacity: "var(--sv-line-opacity, 1)" }} />
    <circle cx="8.5" cy="9.5" r="1.5" stroke="none" style={{ fill: "var(--sv-line, currentColor)", fillOpacity: "var(--sv-line-opacity, 1)" }} />
    <path d="M3.5 17L9 12L13 16L15.5 13.5L20.5 18" fill="none" strokeWidth="2.25" strokeLinecap="butt" strokeLinejoin="miter" style={{ stroke: "var(--sv-line, currentColor)", strokeOpacity: "var(--sv-line-opacity, 1)" }} />
  </>
))

export default ImagemIcon
