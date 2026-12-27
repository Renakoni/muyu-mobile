(() => {
  if (window.top !== window || location.href !== 'muyu://editor/index.html') return

  function connect() {
    window.muyu.mount({
      send(raw) {
        window.webkit.messageHandlers.muyu.postMessage(raw)
      },
      listen(receive) {
        window.muyuReceive = receive
        return () => { delete window.muyuReceive }
      },
    })
  }

  if (window.muyu) connect()
  else window.addEventListener('muyu-ready', connect, { once: true })
})()
