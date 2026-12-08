import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import App from './App.tsx'

describe('App', () => {
  it('renders the app name and tagline', () => {
    const html = renderToString(<App />)

    expect(html).toContain('Logbook')
    expect(html).toContain('A logbook for your focus.')
  })
})
