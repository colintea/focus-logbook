import { Route, Routes } from 'react-router'
import { Sidebar } from './components/Sidebar.tsx'
import { NotFoundPage } from './pages/NotFoundPage.tsx'
import { PlaceholderPage } from './pages/PlaceholderPage.tsx'
import './App.css'

/**
 * The app shell: sidebar plus the current page (D-54). main.tsx wraps it in a
 * BrowserRouter; the smoke test wraps it in a StaticRouter.
 */
function App() {
  return (
    <div className="app">
      <Sidebar />
      <main className="app-main">
        <Routes>
          <Route
            path="/"
            element={<PlaceholderPage title="Timer" message="The timer arrives in the next slices." />}
          />
          <Route path="/stats" element={<PlaceholderPage title="Stats" message="Stats arrive in phase 2." />} />
          <Route path="/tags" element={<PlaceholderPage title="Tags" message="Coming later in phase 1." />} />
          <Route
            path="/settings"
            element={<PlaceholderPage title="Settings" message="Coming later in phase 1." />}
          />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </main>
    </div>
  )
}

export default App
