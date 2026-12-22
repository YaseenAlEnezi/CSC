// Channels of the "terminal" feature, named "terminal:<operation>".
export const invoke = [
  'terminal:open',
  'terminal:write',
  'terminal:resize',
  'terminal:ack',
  'terminal:close',
  'terminal:settings',
  'terminal:save-settings',
  'terminal:open-link',
  'terminal:copy',
  'terminal:paste',
]
export const events = ['terminal:data', 'terminal:exit']
