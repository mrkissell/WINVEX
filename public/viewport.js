(() => {
  const tg = window.Telegram?.WebApp
  const root = document.documentElement
  const view = window.visualViewport
  let frame, retry, reveal, baseline = 0, width = 0
  const editing = () => document.activeElement?.matches('input:not([type=range]):not([type=checkbox]),textarea')
  function update() {
    const h = Math.round(view && view.scale === 1 ? view.height : innerHeight)
    if (!h) return
    if (innerWidth !== width || !editing()) baseline = h
    width = innerWidth
    if (!editing() && window.CSS?.supports('height','100dvh')) root.style.removeProperty('--screen')
    else root.style.setProperty('--screen', h + 'px')
    root.classList.toggle('typing', editing() && baseline - h > 100)
    clearTimeout(reveal)
    if (editing()) reveal = setTimeout(() => {
      if (editing()) document.activeElement.scrollIntoView({block:'nearest'})
    }, 100)
  }
  function resize() {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(update)
  }
  function open() {
    resize()
    clearTimeout(retry)
    if (!tg || document.hidden || tg.isFullscreen || editing()) return
    tg.expand?.()
    retry = setTimeout(() => {
      if (!document.hidden && !tg.isExpanded && !tg.isFullscreen && !editing()) tg.expand?.()
      resize()
    }, 650)
  }
  window.addEventListener('resize', resize)
  view?.addEventListener('resize', resize)
  document.addEventListener('focusin', resize)
  document.addEventListener('focusout', resize)
  document.addEventListener('visibilitychange', open)
  tg?.onEvent?.('activated', open)
  for (const event of ['viewportChanged','safeAreaChanged','contentSafeAreaChanged','fullscreenChanged']) {
    tg?.onEvent?.(event, resize)
  }
  update()
  open()
})()
