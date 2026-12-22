// Channels of the "files" feature, named "files:<operation>".
export const invoke = [
  'files:list',
  'files:read',
  'files:write',
  'files:mkdir',
  'files:rename',
  'files:delete',
  'files:chmod',
  'files:pick-upload',
  'files:upload',
  'files:download',
  'files:cancel',
]
export const events = ['files:transfer']
