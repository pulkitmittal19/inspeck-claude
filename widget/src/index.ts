/* Inspeck — the widget a page loads with one dev-only script tag:
 *
 *   <script src="http://127.0.0.1:4848/inspeck.js"></script>
 *
 * Hover any element to see its CSS; click it to leave a note for Claude.
 */
import { App } from './app'
import { api } from './api'
import { allowedHere, pageUrl, SERVER, TAB_ID, VERSION } from './env'
import { installNetworkHold } from './hold'
import { fileNotice } from './notice'
import { sameOriginTop, topRunsInspeck } from './frames'

type Global = { app?: App; version: string; server: string; tab: string; bind(token: string): Promise<string>; destroy(): void }
declare global { interface Window { __INSPECK__?: Global } }

function boot(): void {
  /* Hot reload re-runs this script; one widget per page. */
  if (window.__INSPECK__?.app) return
  /* In a frame of a page that runs Inspeck: quietly, following that page (see frames.ts). */
  const top = sameOriginTop()
  const app = new App({ quietIn: top && topRunsInspeck(top) ? top : null })
  window.__INSPECK__ = {
    app, version: VERSION, server: SERVER, tab: TAB_ID,
    /* Called by Claude in its browser pane (the bind tool says how). */
    async bind(token: string) {
      try {
        const r = await api.bind(token)
        return `Bound: notes from this tab now go to the Claude session in ${r.project}.`
      } catch (e) {
        return `Not bound: ${(e as Error).message}`
      }
    },
    destroy() { app.destroy(); delete window.__INSPECK__ },
  }
}

if (location.protocol === 'file:') {
  /* Opened by double-click: such a page can't safely talk to Inspeck (any website can pose as one), so say
     what to do instead of staying silent. */
  fileNotice()
} else if (!allowedHere()) {
  console.info(`Inspeck: not starting on ${pageUrl().hostname || location.href}, which isn't this machine.`)
} else {
  /* Now, not at boot: a request already on its way when you freeze is held too. */
  installNetworkHold()
  /* As soon as the page is parsed: no waiting for its images, fonts or trackers. An app that's still attaching
     (hydrating) is safe: until the page has loaded, Inspeck sits at the end of <body> (see core/host). */
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true })
  else boot()
}
