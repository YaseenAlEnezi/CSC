/** @param {{ variant?: 'primary'|'secondary'|'soft'|'quiet'|'destructive', compact?: boolean } & import('react').ComponentProps<'button'>} props */
export function Button({ variant = 'primary', compact = false, className = '', ...rest }) {
  const classes = `button button-${variant}${compact ? ' button-compact' : ''} ${className}`
  return <button type="button" className={classes.trim()} {...rest} />
}

/**
 * A button that is only an icon. `label` shows when it is pointed at, and `target`
 * completes the name that a screen reader says, such as "Restart api".
 *
 * @param {{ icon: any, label: string, target?: string } & import('react').ComponentProps<typeof Button>} props
 */
export function IconButton({ icon: Icon, label, target = '', className = '', ...rest }) {
  return (
    <Button
      variant="quiet"
      className={`button-icon ${className}`.trim()}
      data-tip={label}
      aria-label={`${label} ${target}`.trim()}
      {...rest}
    >
      <Icon size={15} aria-hidden />
    </Button>
  )
}
