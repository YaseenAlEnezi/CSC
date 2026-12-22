import { Globe } from 'lucide-react'
import { EmptyState } from '../../ui/index.js'

function NginxScreen() {
  return (
    <EmptyState icon={Globe} title="Nginx" message="Nginx sites will show here." />
  )
}

export default { id: 'nginx', label: 'Nginx', icon: Globe, Component: NginxScreen }
