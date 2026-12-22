import { Cog } from 'lucide-react'
import { EmptyState } from '../../ui/index.js'

function ServicesScreen() {
  return (
    <EmptyState icon={Cog} title="Services" message="systemd services will show here." />
  )
}

export default { id: 'services', label: 'Services', icon: Cog, Component: ServicesScreen }
