import { AlertsProvider } from './alerts/AlertsProvider.tsx'
import { PopOutProvider } from './popout/PopOutProvider.tsx'
import { MessageProvider } from './shell/MessageProvider.tsx'
import { Shell } from './shell/Shell.tsx'
import { SessionLogProvider } from './storage/SessionLogProvider.tsx'
import { TimerProvider } from './timer/TimerProvider.tsx'
import './App.css'

/**
 * The app: the shell with its sidebar and pages (src/shell), inside what every
 * page shares. main.tsx wraps it in a BrowserRouter; the smoke test wraps it
 * in a StaticRouter.
 *
 * TimerProvider sits around every page, so a running timer carries on while
 * another page is open. SessionLogProvider saves its counted sessions, and
 * gives the sidebar and the pages the times worked out from them (D-82).
 * MessageProvider has the message with Undo, for the shell and the pop-out.
 * PopOutProvider holds the pop-out above the pages, so it keeps
 * working while another page is open (D-120). AlertsProvider plays the chime
 * and shows the notification when a run ends (D-111 to D-113), none while
 * the pop-out is open.
 */
function App() {
  return (
    <TimerProvider>
      <SessionLogProvider>
        <MessageProvider>
          <PopOutProvider>
            <AlertsProvider>
              <Shell />
            </AlertsProvider>
          </PopOutProvider>
        </MessageProvider>
      </SessionLogProvider>
    </TimerProvider>
  )
}

export default App
