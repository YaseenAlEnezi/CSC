const SSH = /^sshd?(@.*)?\.service$/

export const FILTERS = [
  { id: 'all', label: 'All', match: () => true },
  { id: 'running', label: 'Running', match: (service) => service.sub === 'running' },
  { id: 'failed', label: 'Failed', match: (service) => service.active === 'failed' },
]

/** Which actions make sense for a service in this state. */
export function actionsFor({ active, boot }) {
  const running = active === 'active' || active === 'activating' || active === 'reloading'
  const actions = running ? ['restart', 'stop'] : boot === 'masked' ? [] : ['start']
  if (boot === 'enabled' || boot === 'enabled-runtime') actions.push('disable')
  if (boot === 'disabled') actions.push('enable')
  return actions
}

/** The question to ask before an action, or null when it can run at once. */
export function confirmation(action, name) {
  if (SSH.test(name) && ['stop', 'restart', 'disable'].includes(action)) {
    return {
      title: `${capital(action)} the SSH service?`,
      message:
        'Warning: this is the service you are connected through. If it does not come back, you can be locked out of the server, and CSC cannot undo that. Make sure you have another way in, such as your provider’s console.',
    }
  }
  if (action === 'stop') return { title: 'Stop this service?', message: 'It stops running now.' }
  if (action === 'disable') {
    return { title: 'Disable this service?', message: 'It will no longer start when the server boots.' }
  }
  return null
}

export const capital = (word) => word[0].toUpperCase() + word.slice(1)
