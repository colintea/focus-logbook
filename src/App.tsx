import { Route, Routes } from 'react-router'
import { Sidebar } from './components/Sidebar.tsx'
import { NotFoundPage } from './pages/NotFoundPage.tsx'
import { PlaceholderPage } from './pages/PlaceholderPage.tsx'
import { TimerPage } from './pages/TimerPage.tsx'
import { SessionLogProvider } from './storage/SessionLogProvider.tsx'
import { TimerProvider } from './timer/TimerProvider.tsx'
import './App.css'

/**
 * The app shell: sidebar plus the current page (D-54). main.tsx wraps it in a
 * BrowserRouter; the smoke test wraps it in a StaticRouter.
 *
 * TimerProvider sits around every page, so a running timer carries on while
 * another page is open. SessionLogProvider saves its counted sessions, and
 * gives the sidebar its status and the timer footer Today's total (D-82, D-85).
 */
function App() {
  return (
    <TimerProvider>
      <SessionLogProvider>
        <div className="app">
          <Sidebar />
          <main className="app-main">
            <Routes>
              <Route path="/" element={<TimerPage />} />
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
      </SessionLogProvider>
    </TimerProvider>
  )
}

export default App
