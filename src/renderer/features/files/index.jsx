import { Folder } from 'lucide-react'
import { EmptyState } from '../../ui/index.js'

function FilesScreen() {
  return (
    <EmptyState icon={Folder} title="Files" message="The server's files will show here." />
  )
}

export default { id: 'files', label: 'Files', icon: Folder, Component: FilesScreen }
