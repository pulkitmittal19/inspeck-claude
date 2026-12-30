/* The live widget's one script: comments on a deployed site. It runs only where it should (never on a developer's
 * machine, where the notes widget is), once per page, and under its own name so it never meets the notes widget's. */
import { LiveApp } from './app'
import { cloudStore } from './cloud'
import { allowedHere, API, linkedComment, PROJECT, STORE, VERSION } from './env'
import { PANEL_AFTER_LOAD } from './panel'
import { loadMe } from './me'
import { type CommentStore, memoryStore } from './store'

declare global { interface Window { __INSPECK_LIVE__?: { version: string; app: LiveApp } } }

async function boot(): Promise<void> {
  if (window.__INSPECK_LIVE__) return
  /* A frame inside the page: the page's own widget answers for it (frames come later). */
  if (window !== window.top) return
  /* On a developer's machine the notes widget is Inspeck: this one stays off, silently. */
  if (!allowedHere()) return
  let store: CommentStore
  if (STORE === 'memory') store = memoryStore(PROJECT || location.host)
  else {
    if (!PROJECT || !API) return
    const cloud = cloudStore(API, PROJECT)
    /* Off at this address (or the service can't be reached): nothing shows, nothing else is asked. */
    if (!(await cloud.isOn().catch(() => false))) return
    if (window.__INSPECK_LIVE__) return
    cloud.onOff = () => { window.__INSPECK_LIVE__?.app.destroy(); delete window.__INSPECK_LIVE__ }
    store = cloud
  }
  const app = new LiveApp(store, loadMe())
  window.__INSPECK_LIVE__ = { version: VERSION, app }
  /* A link to one comment (⋯ › Copy link): open Inspeck on its thread. */
  const linked = linkedComment()
  if (linked) {
    app.setOpen(true)
    /* Opened from the comments panel on another page: the panel opens here too, the comment selected in it. */
    let fromPanel = false
    try { fromPanel = sessionStorage.getItem(PANEL_AFTER_LOAD) === '1'; sessionStorage.removeItem(PANEL_AFTER_LOAD) } catch { /* not kept */ }
    if (fromPanel) app.panel.toggle(true)
    app.comments.show(linked, true)
  }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => void boot(), { once: true })
else void boot()
