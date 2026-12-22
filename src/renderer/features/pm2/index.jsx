import { Activity } from 'lucide-react'
import { EmptyState } from '../../ui/index.js'

function PM2Screen() {
  return (
    <EmptyState icon={Activity} title="PM2" message="PM2 processes will show here." />
  )
}

export default { id: 'pm2', label: 'PM2', icon: Activity, Component: PM2Screen }
