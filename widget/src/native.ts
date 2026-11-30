/* The browser's own frame and network calls, taken before Freeze holds the
 * page's. Inspeck's own motion and requests use these, so the outline keeps
 * gliding and a note still sends while the page is frozen. */

export { nextFrame, cancelFrame } from './core/frame'

const { fetch: get } = window

export const nativeFetch: typeof fetch = (input, init) => get.call(window, input, init)
