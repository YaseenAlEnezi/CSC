import { Rocket } from 'lucide-react'
import { EmptyState } from '../../ui/index.js'

function ProjectsScreen() {
  return (
    <EmptyState icon={Rocket} title="Projects" message="Projects and deploys will show here." />
  )
}

export default { id: 'projects', label: 'Projects', icon: Rocket, Component: ProjectsScreen }
