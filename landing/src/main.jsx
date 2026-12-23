import { createRoot, hydrateRoot } from 'react-dom/client'
import { App } from './App.jsx'
import './styles.css'

const root = document.getElementById('root')
// The built page already holds the HTML; the dev server starts empty.
if (root.hasChildNodes()) hydrateRoot(root, <App />)
else createRoot(root).render(<App />)
