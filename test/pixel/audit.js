/* In-page audit of a widget's shadow root: values off the spec's grid, and named alignments.
 * Called as audit(root, checks) where checks = [[label, selA, edgeA, selB, edgeB]] (edges: left/right/top/bottom/textLeft/cx/cy). */
window.__audit = function (root, checks) {
  const out = []
  const vis = e => !e.hidden && e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && getComputedStyle(e).display !== 'none' && !(e.closest('[data-state="out"]')) && [e, ...(function* () { let x = e.parentElement; while (x) { yield x; x = x.parentElement } })()].every(x => +getComputedStyle(x).opacity > 0.05)
  const OK = {
    fontSize: [10, 11, 12, 13, 14], lineHeight: [16, 20, 24, 28, 32],
    radius: [0, 2, 3, 4, 6, 8, 16, 999], gap: [0, 2, 4, 6, 8, 12, 16, 24],
    control: [12, 14, 16, 20, 24, 28, 32, 40],
  }
  const px = v => parseFloat(v)
  const seen = new Map()
  const flag = (kind, val, e) => {
    const key = `${kind} ${val} ${e.className || e.tagName}`
    if (!seen.has(key)) { seen.set(key, 1); out.push(`grid: ${kind}=${val} on .${String(e.className).split(' ').join('.') || e.tagName.toLowerCase()} "${(e.textContent || '').trim().slice(0, 24)}"`) }
  }
  for (const e of root.querySelectorAll('*')) {
    if (!vis(e) || e instanceof SVGElement) continue
    const s = getComputedStyle(e)
    const hasText = [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())
    if (hasText) {
      if (!OK.fontSize.includes(px(s.fontSize))) flag('font-size', s.fontSize, e)
      if (s.lineHeight !== 'normal' && !OK.lineHeight.includes(px(s.lineHeight)) && px(s.lineHeight) !== px(s.fontSize)) flag('line-height', s.lineHeight, e)
    }
    const r = s.borderTopLeftRadius
    if (r && !r.includes('%') && !OK.radius.includes(px(r)) && px(r) < 999) flag('radius', r, e)
    if ((s.display.includes('flex') || s.display.includes('grid')) && s.gap !== 'normal') for (const g of s.gap.split(' ')) if (!OK.gap.includes(px(g))) flag('gap', g, e)
    if (e.tagName === 'BUTTON' || e.classList.contains('av') || e.classList.contains('pin') || e.classList.contains('marker')) {
      const b = e.getBoundingClientRect()
      if (b.height && !OK.control.includes(Math.round(b.height * 4) / 4)) flag('control-height', `${b.height}px`, e)
    }
  }
  const edge = (e, k) => {
    if (k === 'textLeft' || k === 'textRight') {
      const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode()) && !n.textContent.trim());
      if (!n) return null
      const rg = document.createRange(); rg.selectNodeContents(n); const b = rg.getClientRects()[0]
      return k === 'textLeft' ? b.left : b.right
    }
    const b = e.getBoundingClientRect()
    return k === 'cx' ? b.left + b.width / 2 : k === 'cy' ? b.top + b.height / 2 : b[k]
  }
  for (const [label, a, ea, bsel, eb, want = 0] of checks) {
    const A = [...root.querySelectorAll(a)].filter(vis), B = [...root.querySelectorAll(bsel)].filter(vis)
    if (!A.length || !B.length) { out.push(`align: ${label}: missing (${A.length} / ${B.length})`); continue }
    for (let i = 0; i < Math.min(A.length, B.length); i++) {
      const va = edge(A[i], ea), vb = edge(B[i], eb)
      if (va == null || vb == null) continue
      const d = Math.round((vb - va - want) * 100) / 100
      if (Math.abs(d) > 0.5) out.push(`align: ${label} [${i}] off by ${d}px`)
    }
  }
  return out
}
