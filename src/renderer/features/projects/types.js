import { Container, FileCode, Hexagon, Layers, Triangle, Zap } from 'lucide-react'

export const TYPES = {
  node: { label: 'Node / Express', icon: Hexagon },
  nextjs: { label: 'Next.js', icon: Triangle },
  vite: { label: 'Vite', icon: Zap },
  strapi: { label: 'Strapi', icon: Layers },
  static: { label: 'Static site', icon: FileCode },
  docker: { label: 'Docker Compose', icon: Container },
}
