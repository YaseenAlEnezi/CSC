import { useRef } from 'react'
import { useLatestRelease } from './hooks.js'
import { Header } from './sections/Header.jsx'
import { Hero } from './sections/Hero.jsx'
import { AppDemo } from './sections/AppDemo.jsx'
import { Deploy } from './sections/Deploy.jsx'
import { Import } from './sections/Import.jsx'
import { Privacy } from './sections/Privacy.jsx'
import { Download } from './sections/Download.jsx'
import { Footer } from './sections/Footer.jsx'
import { PageCable } from './PageCable.jsx'

export function App() {
  const release = useLatestRelease()
  const pageRef = useRef(null)
  const stageRef = useRef(null)
  const endRef = useRef(null)
  return (
    <>
      <Header />
      <Hero version={release?.tag_name} stageRef={stageRef} />
      <main id="page" ref={pageRef}>
        <PageCable pageRef={pageRef} fromRef={stageRef} toRef={endRef} />
        <AppDemo />
        <Deploy />
        <Import />
        <Privacy />
        <Download release={release} />
        <Footer endRef={endRef} />
      </main>
    </>
  )
}
