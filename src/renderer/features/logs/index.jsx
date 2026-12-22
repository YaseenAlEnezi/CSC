import { ScrollText } from 'lucide-react'
import { EmptyState } from '../../ui/index.js'

function LogsScreen() {
  return (
    <EmptyState icon={ScrollText} title="Logs" message="Server logs will show here." />
  )
}

export default { id: 'logs', label: 'Logs', icon: ScrollText, Component: LogsScreen }
