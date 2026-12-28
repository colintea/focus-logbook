import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import App from './App.tsx'

// Global styles and the theme are loaded by index.html, before this script runs.
// A change of page isn't a React transition (useTransitions): the old page would still hear the next keys, so what you
// type right after N would run as shortcuts instead of going into the note (D-190).
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter useTransitions={false}>
      <App />
    </BrowserRouter>
  </StrictMode>,
)
