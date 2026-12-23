/** The hub of the app's icon. */
export function Mark({ size = 24 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden>
      <g stroke="var(--accent)" strokeWidth="2.6" strokeLinecap="round">
        <path d="M24 25V10M24 25 9.5 34.5M24 25l14.5 9.5" />
        <g fill="var(--sidebar)">
          <circle cx="24" cy="8" r="4.6" />
          <circle cx="8.5" cy="35.5" r="4.6" />
          <circle cx="39.5" cy="35.5" r="4.6" />
        </g>
      </g>
      <circle cx="24" cy="25" r="7.6" fill="var(--accent)" />
      <circle cx="24" cy="25" r="3" fill="var(--success-deep)" />
    </svg>
  )
}
