/** @param {{ variant?: 'primary'|'secondary'|'quiet'|'destructive', compact?: boolean } & import('react').ComponentProps<'button'>} props */
export function Button({ variant = 'primary', compact = false, className = '', ...rest }) {
  const classes = `button button-${variant}${compact ? ' button-compact' : ''} ${className}`
  return <button type="button" className={classes.trim()} {...rest} />
}
