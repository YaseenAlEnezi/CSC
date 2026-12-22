import { Container } from 'lucide-react'
import { EmptyState } from '../../ui/index.js'

function DockerScreen() {
  return (
    <EmptyState icon={Container} title="Docker" message="Containers will show here." />
  )
}

export default { id: 'docker', label: 'Docker', icon: Container, Component: DockerScreen }
