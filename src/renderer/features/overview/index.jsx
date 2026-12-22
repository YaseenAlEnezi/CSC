import { Gauge } from 'lucide-react'
import { EmptyState } from '../../ui/index.js'

function OverviewScreen() {
  return (
    <EmptyState icon={Gauge} title="Overview" message="CPU, memory, disks and processes will show here." />
  )
}

export default { id: 'overview', label: 'Overview', icon: Gauge, Component: OverviewScreen }
