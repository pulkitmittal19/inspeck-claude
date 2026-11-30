/* The browser's own frame calls, taken when the bundle runs, before anything (Freeze, in the notes widget) holds
 * the page's. Inspeck's own motion uses these, so the outline keeps gliding while the page is frozen. */

const { requestAnimationFrame: request, cancelAnimationFrame: cancel } = window

export const nextFrame: typeof requestAnimationFrame = cb => request.call(window, cb)
export const cancelFrame: typeof cancelAnimationFrame = id => cancel.call(window, id)
