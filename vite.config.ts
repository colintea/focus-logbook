import react from '@vitejs/plugin-react'
import { configDefaults, defineConfig } from 'vitest/config'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  test: {
    // design/ is reference only, never run.
    exclude: [...configDefaults.exclude, 'design/**'],
  },
})
