import { quote } from '../../ssh/quote.js'

export const ACTIONS = Object.freeze({ start: 'start', stop: 'stop', restart: 'restart', remove: 'rm' })

const need = 'command -v docker >/dev/null 2>&1 || exit 127\n'

export const list = `${need}docker ps -a --format '{{json .}}'`
export const stats = `${need}docker stats --no-stream --format '{{json .}}'`
export const action = (name, container) => `${need}docker ${ACTIONS[name]} -- ${quote(container)}`
export const check = (container) => `${need}docker inspect --format '{{.Id}}' -- ${quote(container)}`
export const logs = (container) => `${need}exec docker logs --tail 500 --follow -- ${quote(container)}`
