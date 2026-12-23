// Puts the Arabic page into dist/index.html as plain HTML, so that it shows before the
// scripts load and search engines and link previews can read it. React then takes it over.
import { readFile, writeFile } from 'node:fs/promises'
import { render } from './node_modules/.prerender/prerender.js'

const file = new URL('dist/index.html', import.meta.url)
const empty = '<div id="root"></div>'
const html = await readFile(file, 'utf8')
if (!html.includes(empty)) throw new Error(`dist/index.html has no ${empty}`)
await writeFile(file, html.replace(empty, () => `<div id="root">${render()}</div>`))
