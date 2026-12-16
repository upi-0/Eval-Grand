#
#          nimper-proxy — Performance Benchmark Suite
#
# Run with:
#   nim c -d:release -r tests/bench_proxy.nim
#

import std/[net, nativesockets, strutils, os, times, algorithm, math, atomics, locks]
import nimper
import nimper_proxy/[config, certs, server]

type
  UpstreamArgs = object
    httpPort: Port
    httpsPort: Port
    caDir: string

  ProxyArgs = object
    cfg: ProxyConfig

  BenchWorkerArgs = object
    workerId: int
    proxyPort: int
    upstreamPort: int
    iterations: int
    mode: int # 0=http_small, 1=https_connect, 2=chunked_stream, 3=post_body
    latencies: ptr seq[float64]
    errors: ptr Atomic[int]
    bytesTransferred: ptr Atomic[int64]

  CertBenchArgs = object
    caDir: string
    iterations: int
    hosts: seq[string]

  IdleClientArgs = object
    proxyPort: int
    upstreamPort: int
    holdMs: int
    readyCount: ptr Atomic[int]

proc sendAllRaw(sock: net.Socket, s: string) =
  var sent = 0
  while sent < s.len:
    let n = sock.send(unsafeAddr s[sent], s.len - sent)
    if n <= 0:
      break
    sent += n

proc handleBenchUpstreamClient(client: net.Socket, isTls: bool) =
  defer:
    try: client.close() except CatchableError: discard
  try:
    client.setSockOpt(OptNoDelay, true, level = cint(IPPROTO_TCP))
    while true:
      let reqLine = client.recvLine()
      if reqLine.len == 0:
        break
      let parts = reqLine.strip().splitWhitespace()
      let path = if parts.len > 1: parts[1] else: "/"
      var contentLen = 0
      var keepAlive = true
      while true:
        let line = client.recvLine()
        if line == "\r\n" or line == "\n" or line.len == 0:
          break
        let colon = line.find(':')
        if colon > 0:
          let k = line[0 ..< colon].strip().toLowerAscii()
          let v = line[colon + 1 .. ^1].strip()
          if k == "content-length":
            try: contentLen = parseInt(v) except CatchableError: contentLen = 0
          elif k == "connection":
            if "close" in v.toLowerAscii():
              keepAlive = false

      if contentLen > 0:
        var remaining = contentLen
        var discardBuf = newString(min(65536, remaining))
        while remaining > 0:
          let got = client.recv(addr discardBuf[0], min(discardBuf.len, remaining))
          if got <= 0:
            return
          remaining -= got

      if path == "/small":
        const body = """{"ok":true,"msg":"hello-bench"}"""
        let resp = "HTTP/1.1 200 OK\r\n" &
                   "Content-Type: application/json\r\n" &
                   "Content-Length: " & $body.len & "\r\n" &
                   "Connection: " & (if keepAlive: "keep-alive" else: "close") & "\r\n\r\n" & body
        sendAllRaw(client, resp)
      elif path == "/chunked":
        # Send 2 MiB as chunked (forces proxy to stream with chunked transfer-encoding)
        const chunkData = repeat('A', 32768)
        const numChunks = 64 # 64 * 32 KiB = 2 MiB
        let head = "HTTP/1.1 200 OK\r\n" &
                   "Content-Type: application/octet-stream\r\n" &
                   "Transfer-Encoding: chunked\r\n" &
                   "Connection: close\r\n\r\n"
        sendAllRaw(client, head)
        let framed = toHex(chunkData.len).strip(leading = true, trailing = false, chars = {'0'}).toLowerAscii() &
                     "\r\n" & chunkData & "\r\n"
        for _ in 0 ..< numChunks:
          sendAllRaw(client, framed)
        sendAllRaw(client, "0\r\n\r\n")
        break
      elif path == "/upload":
        let body = "{\"received\":" & $contentLen & "}"
        let resp = "HTTP/1.1 200 OK\r\n" &
                   "Content-Type: application/json\r\n" &
                   "Content-Length: " & $body.len & "\r\n" &
                   "Connection: close\r\n\r\n" & body
        sendAllRaw(client, resp)
        break
      else:
        let resp = "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
        sendAllRaw(client, resp)
        break

      if not keepAlive:
        break
  except CatchableError:
    discard

type
  UpstreamQueue = object
    lock: Lock
    notEmpty: Cond
    buf: array[1024, SocketHandle]
    head, tail, count: int

  UpstreamPoolWorkerArgs = object
    q: ptr UpstreamQueue
    isTls: bool
    certPair: CertPair

proc upEnqueue(q: ptr UpstreamQueue, fd: SocketHandle) =
  acquire(q.lock)
  if q.count < 1024:
    q.buf[q.tail] = fd
    q.tail = (q.tail + 1) mod 1024
    inc q.count
    signal(q.notEmpty)
  else:
    fd.close()
  release(q.lock)

proc upDequeue(q: ptr UpstreamQueue): SocketHandle =
  acquire(q.lock)
  while q.count == 0:
    wait(q.notEmpty, q.lock)
  result = q.buf[q.head]
  q.head = (q.head + 1) mod 1024
  dec q.count
  release(q.lock)

proc upstreamPoolWorker(args: UpstreamPoolWorkerArgs) {.thread.} =
  {.cast(gcsafe).}:
    var sslCtx: SslContext = nil
    if args.isTls:
      sslCtx = createServerSslContext(args.certPair)
    while true:
      let fd = upDequeue(args.q)
      if fd == osInvalidSocket:
        break
      let client = newSocket(fd, buffered = true)
      if args.isTls:
        try:
          wrapConnectedSocket(sslCtx, client, handshakeAsServer, "127.0.0.1")
          handleBenchUpstreamClient(client, isTls = true)
        except CatchableError:
          try: client.close() except CatchableError: discard
      else:
        handleBenchUpstreamClient(client, isTls = false)

proc runUpstreamHttp(args: UpstreamArgs) {.thread.} =
  {.cast(gcsafe).}:
    var q = cast[ptr UpstreamQueue](allocShared0(sizeof(UpstreamQueue)))
    initLock(q.lock)
    initCond(q.notEmpty)
    var workers = newSeq[Thread[UpstreamPoolWorkerArgs]](16)
    for i in 0 ..< workers.len:
      createThread(workers[i], upstreamPoolWorker, UpstreamPoolWorkerArgs(q: q, isTls: false))
    var srv = newSocket()
    srv.setSockOpt(OptReuseAddr, true)
    srv.bindAddr(args.httpPort, "127.0.0.1")
    srv.listen()
    let srvFd = srv.getFd()
    while true:
      try:
        let (fd, _) = nativesockets.accept(srvFd)
        if fd != osInvalidSocket:
          upEnqueue(q, fd)
      except CatchableError:
        break

proc runUpstreamHttps(args: UpstreamArgs) {.thread.} =
  {.cast(gcsafe).}:
    let certPair = getOrCreateHostCert(args.caDir, "127.0.0.1")
    var q = cast[ptr UpstreamQueue](allocShared0(sizeof(UpstreamQueue)))
    initLock(q.lock)
    initCond(q.notEmpty)
    var workers = newSeq[Thread[UpstreamPoolWorkerArgs]](16)
    for i in 0 ..< workers.len:
      createThread(workers[i], upstreamPoolWorker, UpstreamPoolWorkerArgs(q: q, isTls: true, certPair: certPair))
    var srv = newSocket()
    srv.setSockOpt(OptReuseAddr, true)
    srv.bindAddr(args.httpsPort, "127.0.0.1")
    srv.listen()
    let srvFd = srv.getFd()
    while true:
      try:
        let (fd, _) = nativesockets.accept(srvFd)
        if fd != osInvalidSocket:
          upEnqueue(q, fd)
      except CatchableError:
        break

proc runProxyBg(args: ProxyArgs) {.thread.} =
  {.cast(gcsafe).}:
    try:
      runProxyServer(args.cfg)
    except CatchableError as e:
      stderr.writeLine("[bench proxy error] " & e.msg)

proc readFullHttpResponse(sock: net.Socket): int64 =
  let statusLine = sock.recvLine()
  if not statusLine.startsWith("HTTP/1.1 200"):
    return -1
  var contentLen = -1
  var isChunked = false
  while true:
    let line = sock.recvLine()
    if line == "\r\n" or line == "\n" or line.len == 0:
      break
    let colon = line.find(':')
    if colon > 0:
      let k = line[0 ..< colon].strip().toLowerAscii()
      let v = line[colon + 1 .. ^1].strip()
      if k == "content-length":
        contentLen = parseInt(v)
      elif k == "transfer-encoding" and "chunked" in v.toLowerAscii():
        isChunked = true

  var total: int64 = 0
  if isChunked:
    var buf = newString(65536)
    while true:
      let szLine = sock.recvLine().strip()
      if szLine.len == 0:
        return -1
      let chunkLen = parseHexInt(szLine)
      if chunkLen == 0:
        discard sock.recvLine()
        break
      var rem = chunkLen
      while rem > 0:
        let got = sock.recv(addr buf[0], min(buf.len, rem))
        if got <= 0:
          return -1
        rem -= got
        total += got
      discard sock.recvLine()
  elif contentLen > 0:
    var buf = newString(min(65536, contentLen))
    var rem = contentLen
    while rem > 0:
      let got = sock.recv(addr buf[0], min(buf.len, rem))
      if got <= 0:
        return -1
      rem -= got
      total += got
  return total

proc benchWorkerProc(args: BenchWorkerArgs) {.thread.} =
  {.cast(gcsafe).}:
    let postPayload = if args.mode == 3: repeat('P', 512 * 1024) else: "" # 512 KiB POST
    for i in 0 ..< args.iterations:
      let t0 = epochTime()
      var ok = false
      var nbytes: int64 = 0
      try:
        if args.mode == 0:
          # Plain HTTP small GET
          var sock = newSocket()
          defer:
            try: sock.close() except CatchableError: discard
          sock.connect("127.0.0.1", Port(args.proxyPort))
          sock.setSockOpt(OptNoDelay, true, level = cint(IPPROTO_TCP))
          let req = "GET http://127.0.0.1:" & $args.upstreamPort & "/small HTTP/1.1\r\n" &
                    "Host: 127.0.0.1:" & $args.upstreamPort & "\r\n" &
                    "Connection: close\r\n\r\n"
          sendAllRaw(sock, req)
          nbytes = readFullHttpResponse(sock)
          ok = nbytes >= 0
        elif args.mode == 1:
          # HTTPS CONNECT MITM + GET
          var sock = newSocket()
          var ctx = newContext(verifyMode = CVerifyNone)
          defer:
            try: sock.close() except CatchableError: discard
            try: ctx.destroyContext() except CatchableError: discard
          sock.connect("127.0.0.1", Port(args.proxyPort))
          sock.setSockOpt(OptNoDelay, true, level = cint(IPPROTO_TCP))
          let auth = "127.0.0.1:" & $args.upstreamPort
          sendAllRaw(sock, "CONNECT " & auth & " HTTP/1.1\r\nHost: " & auth & "\r\n\r\n")
          let cLine = sock.recvLine()
          if cLine.startsWith("HTTP/1.1 200"):
            while true:
              let l = sock.recvLine()
              if l == "\r\n" or l == "\n" or l.len == 0:
                break
            wrapConnectedSocket(ctx, sock, handshakeAsClient, "127.0.0.1")
            sendAllRaw(sock, "GET /small HTTP/1.1\r\nHost: " & auth & "\r\nConnection: close\r\n\r\n")
            nbytes = readFullHttpResponse(sock)
            ok = nbytes >= 0
        elif args.mode == 2:
          # Chunked 2 MiB stream
          var sock = newSocket()
          defer:
            try: sock.close() except CatchableError: discard
          sock.connect("127.0.0.1", Port(args.proxyPort))
          sock.setSockOpt(OptNoDelay, true, level = cint(IPPROTO_TCP))
          let req = "GET http://127.0.0.1:" & $args.upstreamPort & "/chunked HTTP/1.1\r\n" &
                    "Host: 127.0.0.1:" & $args.upstreamPort & "\r\n" &
                    "Connection: close\r\n\r\n"
          sendAllRaw(sock, req)
          nbytes = readFullHttpResponse(sock)
          ok = nbytes == 2 * 1024 * 1024
        elif args.mode == 3:
          # 512 KiB POST upload
          var sock = newSocket()
          defer:
            try: sock.close() except CatchableError: discard
          sock.connect("127.0.0.1", Port(args.proxyPort))
          sock.setSockOpt(OptNoDelay, true, level = cint(IPPROTO_TCP))
          let head = "POST http://127.0.0.1:" & $args.upstreamPort & "/upload HTTP/1.1\r\n" &
                     "Host: 127.0.0.1:" & $args.upstreamPort & "\r\n" &
                     "Content-Length: " & $postPayload.len & "\r\n" &
                     "Connection: close\r\n\r\n"
          sendAllRaw(sock, head)
          sendAllRaw(sock, postPayload)
          let r = readFullHttpResponse(sock)
          nbytes = postPayload.len
          ok = r >= 0
      except CatchableError as e:
        if i == 0 and args.workerId == 0:
          stderr.writeLine("[bench worker mode=" & $args.mode & " err] " & e.msg)
        ok = false

      let elapsedMs = (epochTime() - t0) * 1000.0
      args.latencies[][i] = elapsedMs
      if ok:
        discard args.bytesTransferred[].fetchAdd(nbytes)
      else:
        discard args.errors[].fetchAdd(1)

proc certBenchWorker(args: CertBenchArgs) {.thread.} =
  {.cast(gcsafe).}:
    for i in 0 ..< args.iterations:
      let host = args.hosts[i mod args.hosts.len]
      discard getOrCreateHostCert(args.caDir, host)

proc idleClientWorker(args: IdleClientArgs) {.thread.} =
  {.cast(gcsafe).}:
    var sock = newSocket()
    defer:
      try: sock.close() except CatchableError: discard
    try:
      sock.connect("127.0.0.1", Port(args.proxyPort))
      sock.setSockOpt(OptNoDelay, true, level = cint(IPPROTO_TCP))
      # Send one keep-alive request so the proxy keeps the connection open
      let req = "GET http://127.0.0.1:" & $args.upstreamPort & "/small HTTP/1.1\r\n" &
                "Host: 127.0.0.1:" & $args.upstreamPort & "\r\n" &
                "Connection: keep-alive\r\n\r\n"
      sendAllRaw(sock, req)
      discard readFullHttpResponse(sock)
      discard args.readyCount[].fetchAdd(1)
      # Sit idle while holding the keep-alive socket open
      sleep(args.holdMs)
      # Send a second request on the same keep-alive socket to verify reuse still works
      sendAllRaw(sock, req)
      discard readFullHttpResponse(sock)
    except CatchableError:
      discard args.readyCount[].fetchAdd(1)

proc summarize(name: string, totalElapsed: float64, allLatencies: var seq[float64],
               errors: int, totalBytes: int64 = 0) =
  allLatencies.sort()
  let n = allLatencies.len
  let p50 = if n > 0: allLatencies[n div 2] else: 0.0
  let p95 = if n > 0: allLatencies[min(n - 1, int(float64(n) * 0.95))] else: 0.0
  let maxLat = if n > 0: allLatencies[n - 1] else: 0.0
  let rps = float64(n - errors) / max(0.0001, totalElapsed)
  var extra = ""
  if totalBytes > 0:
    let mbps = (float64(totalBytes) / (1024.0 * 1024.0)) / max(0.0001, totalElapsed)
    extra = " | " & formatFloat(mbps, ffDecimal, 1) & " MiB/s"
  echo "  ", name, ":"
  echo "    total=", formatFloat(totalElapsed * 1000.0, ffDecimal, 1), " ms | ",
       "rps=", formatFloat(rps, ffDecimal, 1), " req/s | ",
       "p50=", formatFloat(p50, ffDecimal, 2), " ms | ",
       "p95=", formatFloat(p95, ffDecimal, 2), " ms | ",
       "max=", formatFloat(maxLat, ffDecimal, 2), " ms", extra,
       " | errors=", errors

proc runParallelBench(name: string, numClients, itersPerClient, mode, proxyPort, upstreamPort: int) =
  var threads = newSeq[Thread[BenchWorkerArgs]](numClients)
  var latSeqs = newSeq[seq[float64]](numClients)
  for i in 0 ..< numClients:
    latSeqs[i] = newSeq[float64](itersPerClient)
  var errors: Atomic[int]
  var totalBytes: Atomic[int64]
  errors.store(0)
  totalBytes.store(0)

  let t0 = epochTime()
  for i in 0 ..< numClients:
    createThread(threads[i], benchWorkerProc, BenchWorkerArgs(
      workerId: i,
      proxyPort: proxyPort,
      upstreamPort: upstreamPort,
      iterations: itersPerClient,
      mode: mode,
      latencies: addr latSeqs[i],
      errors: addr errors,
      bytesTransferred: addr totalBytes
    ))
  joinThreads(threads)
  let elapsed = epochTime() - t0

  var allLat: seq[float64] = @[]
  for i in 0 ..< numClients:
    allLat.add(latSeqs[i])
  summarize(name, elapsed, allLat, errors.load(), totalBytes.load())

proc main() =
  let benchCaDir = getTempDir() / "nimper_proxy_bench_ca"
  if dirExists(benchCaDir):
    removeDir(benchCaDir)

  ensureGlobalInit()
  discard ensureRootCa(benchCaDir)
  discard getOrCreateHostCert(benchCaDir, "127.0.0.1")

  let httpUpPort = Port(29180)
  let httpsUpPort = Port(29443)
  let mainProxyPort = 29080
  let starvProxyPort = 29081

  var upHttpThread, upHttpsThread: Thread[UpstreamArgs]
  let upArgs = UpstreamArgs(httpPort: httpUpPort, httpsPort: httpsUpPort, caDir: benchCaDir)
  createThread(upHttpThread, runUpstreamHttp, upArgs)
  createThread(upHttpsThread, runUpstreamHttps, upArgs)

  var mainCfg = initDefaultProxyConfig()
  mainCfg.bindAddr = "127.0.0.1"
  mainCfg.port = mainProxyPort
  mainCfg.workerThreads = 16
  mainCfg.verifySsl = false
  mainCfg.caDir = benchCaDir
  mainCfg.defaultHeaders = false
  var mainProxyThread: Thread[ProxyArgs]
  createThread(mainProxyThread, runProxyBg, ProxyArgs(cfg: mainCfg))

  var starvCfg = mainCfg
  starvCfg.port = starvProxyPort
  starvCfg.workerThreads = 8
  var starvProxyThread: Thread[ProxyArgs]
  createThread(starvProxyThread, runProxyBg, ProxyArgs(cfg: starvCfg))

  sleep(300)

  echo "=== nimper-proxy Benchmark Suite ==="

  # 0. Micro-benchmark: getOrCreateHostCert cache hit (8 threads x 100 lookups = 800)
  block:
    var hosts: seq[string] = @[]
    for i in 1 .. 16:
      let h = "bench" & $i & ".example.test"
      hosts.add(h)
      discard getOrCreateHostCert(benchCaDir, h)
    const numThreads = 8
    const iters = 100
    var threads = newSeq[Thread[CertBenchArgs]](numThreads)
    let t0 = epochTime()
    for i in 0 ..< numThreads:
      createThread(threads[i], certBenchWorker, CertBenchArgs(
        caDir: benchCaDir, iterations: iters, hosts: hosts
      ))
    joinThreads(threads)
    let elapsed = epochTime() - t0
    let ops = float64(numThreads * iters) / max(0.0001, elapsed)
    echo "  [Bench 0] Cert cache hit (8 threads x 100 = 800 lookups):"
    echo "    total=", formatFloat(elapsed * 1000.0, ffDecimal, 1), " ms | ",
         formatFloat(ops, ffDecimal, 1), " lookups/s"

  # 1. Plain HTTP forward proxy throughput (8 clients x 50 = 400 requests)
  runParallelBench("[Bench 1] Plain HTTP GET /small (8 clients x 50 = 400 reqs)",
                   8, 50, 0, mainProxyPort, int(httpUpPort))

  # 2. HTTPS CONNECT MITM + GET (8 clients x 25 = 200 fresh TLS tunnels)
  runParallelBench("[Bench 2] HTTPS CONNECT MITM GET /small (8 clients x 25 = 200 tunnels)",
                   8, 25, 1, mainProxyPort, int(httpsUpPort))

  # 3. Chunked streaming 2 MiB x 80 = 160 MiB (4 clients x 20)
  runParallelBench("[Bench 3] Chunked Stream 2 MiB (4 clients x 20 = 160 MiB)",
                   4, 20, 2, mainProxyPort, int(httpUpPort))

  # 4. Large POST 512 KiB x 120 = 60 MiB (4 clients x 30)
  runParallelBench("[Bench 4] Large POST 512 KiB (4 clients x 30 = 60 MiB)",
                   4, 30, 3, mainProxyPort, int(httpUpPort))

  # 5. Keep-alive starvation test: 8-worker proxy with 16 idle keep-alive clients held for 1500ms
  block:
    const idleClients = 16
    const holdMs = 1500
    var idleThreads = newSeq[Thread[IdleClientArgs]](idleClients)
    var readyCount: Atomic[int]
    readyCount.store(0)
    for i in 0 ..< idleClients:
      createThread(idleThreads[i], idleClientWorker, IdleClientArgs(
        proxyPort: starvProxyPort,
        upstreamPort: int(httpUpPort),
        holdMs: holdMs,
        readyCount: addr readyCount
      ))
    # Wait up to 800ms for at least 8 idle clients to connect & finish warm-up
    var waited = 0
    while readyCount.load() < 8 and waited < 800:
      sleep(20)
      waited += 20
    sleep(100) # let them sit idle

    # Now send 16 active requests on the same 8-worker proxy while idle clients are parked!
    runParallelBench("[Bench 5] Active GETs during 16 idle keep-alive clients (8 workers, 1500ms hold)",
                     4, 4, 0, starvProxyPort, int(httpUpPort))
    joinThreads(idleThreads)

  removeDir(benchCaDir)
  quit(0)

main()
