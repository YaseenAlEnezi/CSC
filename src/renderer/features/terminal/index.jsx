import { SquareTerminal } from 'lucide-react'
import { EmptyState } from '../../ui/index.js'

function TerminalScreen() {
  return (
    <EmptyState icon={SquareTerminal} title="Terminal" message="The built-in terminal will show here." />
  )
}

export default { id: 'terminal', label: 'Terminal', icon: SquareTerminal, keepAlive: true, Component: TerminalScreen }
