import { Route, Routes } from 'react-router'
import { AlertsProvider } from './alerts/AlertsProvider.tsx'
import { Sidebar } from './components/Sidebar.tsx'
import { NotFoundPage } from './pages/NotFoundPage.tsx'
import { PlaceholderPage } from './pages/PlaceholderPage.tsx'
import { PopOutProvider } from './popout/PopOutProvider.tsx'
import { SettingsPage } from './pages/SettingsPage.tsx'
import { TagsPage } from './pages/TagsPage.tsx'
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
 * PopOutProvider holds the pop-out mini timer above the pages, so it keeps
 * working while another page is open (D-120). AlertsProvider plays the chime
 * and shows the notification when a run ends (D-111 to D-113), none while
 * the pop-out is open.
 */
function App() {
  return (
    <TimerProvider>
      <SessionLogProvider>
        <PopOutProvider>
          <AlertsProvider>
            <div className="app">
              <Sidebar />
              <main className="app-main">
                <Routes>
                  <Route path="/" element={<TimerPage />} />
                  <Route path="/stats" element={<PlaceholderPage title="Stats" message="Stats arrive in phase 2." />} />
                  <Route path="/tags" element={<TagsPage />} />
                  <Route path="/settings" element={<SettingsPage />} />
                  <Route path="*" element={<NotFoundPage />} />
                </Routes>
              </main>
            </div>
          </AlertsProvider>
        </PopOutProvider>
      </SessionLogProvider>
    </TimerProvider>
  )
}

export default App
