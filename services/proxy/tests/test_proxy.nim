#
#          nimper-proxy — End-to-End Automated Test Suite
#

import std/[unittest, strutils, json, net, nativesockets, os, osproc, tables, times, atomics, base64]
import nimper
import nimper_proxy/[config, certs, server]

var upstreamAbortedCount: Atomic[int]
var upstreamChunksSentAfterAbort: Atomic[int]

type
  UpstreamServerArgs = object
    httpPort: Port
    httpsPort: Port
    caDir: string

  ProxyServerArgs = object
    cfg: ProxyConfig

proc handleUpstreamClient(client: net.Socket, port: Port, isTls: bool) =
  try:
    var reqLine = client.recvLine()
    if reqLine.len == 0:
      return
    let parts = reqLine.strip().splitWhitespace()
    let meth = if parts.len > 0: parts[0] else: "GET"
    let path = if parts.len > 1: parts[1] else: "/"

    var headers = initTable[string, string]()
    var rawHeaders: seq[string] = @[]
    var contentLength = 0
    while true:
      let line = client.recvLine()
      if line == "\r\n" or line == "" or line == "\n":
        break
      let stripped = line.strip()
      rawHeaders.add(stripped)
      let colon = stripped.find(':')
      if colon > 0:
        let k = stripped[0 ..< colon].strip().toLowerAscii()
        let v = stripped[colon + 1 .. ^1].strip()
        headers[k] = v
        if k == "content-length":
          try: contentLength = parseInt(v) except ValueError: contentLength = 0

    var body = ""
    if contentLength > 0:
      body = client.recv(contentLength)

    if path == "/echo":
      let payload = $(%*{
        "scheme": (if isTls: "https" else: "http"),
        "method": meth,
        "path": path,
        "body": body,
        "user_agent": headers.getOrDefault("user-agent", ""),
        "sec_ch_ua": headers.getOrDefault("sec-ch-ua", ""),
        "custom_header": headers.getOrDefault("x-custom-header", ""),
        "accept_encoding": headers.getOrDefault("accept-encoding", ""),
        "range": headers.getOrDefault("range", ""),
        "impersonate_leaked": headers.getOrDefault("x-impersonate", ""),
        "raw_headers": rawHeaders
      })
      let resp = "HTTP/1.1 200 OK\r\n" &
                 "Content-Type: application/json\r\n" &
                 "X-Upstream-Mode: " & (if isTls: "tls" else: "plain") & "\r\n" &
                 "Content-Length: " & $payload.len & "\r\n" &
                 "Connection: close\r\n\r\n" & payload
      client.send(resp)
    elif path == "/video.mp4":
      let rangeHdr = headers.getOrDefault("range", "")
      if rangeHdr == "bytes=999999999-":
        let resp = "HTTP/1.1 416 Range Not Satisfiable\r\n" &
                   "Content-Range: bytes */10485760\r\n" &
                   "Content-Length: 0\r\n" &
                   "Connection: close\r\n\r\n"
        client.send(resp)
      else:
        # Simulate a slow 20 MB stream sent in 64 KB chunks every 40ms
        let chunk = repeat('V', 65536)
        let totalChunks = 50
        let totalSize = chunk.len * totalChunks
        let respHead = "HTTP/1.1 206 Partial Content\r\n" &
                       "Content-Type: video/mp4\r\n" &
                       "Accept-Ranges: bytes\r\n" &
                       "X-Upstream-Accept-Encoding: " & headers.getOrDefault("accept-encoding", "") & "\r\n" &
                       "Content-Range: bytes 0-" & $(totalSize - 1) & "/" & $totalSize & "\r\n" &
                       "Content-Length: " & $totalSize & "\r\n" &
                       "Connection: close\r\n\r\n"
        client.send(respHead)
        var sentChunks = 0
        for i in 0 ..< totalChunks:
          try:
            let n = client.send(unsafeAddr chunk[0], chunk.len)
            if n <= 0:
              discard upstreamAbortedCount.fetchAdd(1)
              break
            inc(sentChunks)
            sleep(40)
          except CatchableError:
            discard upstreamAbortedCount.fetchAdd(1)
            break
        upstreamChunksSentAfterAbort.store(sentChunks)
    elif path == "/redirect":
      let proto = if isTls: "https" else: "http"
      let loc = proto & "://127.0.0.1:" & $int(port) & "/echo"
      let resp = "HTTP/1.1 302 Found\r\nLocation: " & loc & "\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
      client.send(resp)
    elif path == "/set-cookie":
      let payload = """{"ok":true}"""
      let resp = "HTTP/1.1 200 OK\r\n" &
                 "Content-Type: application/json\r\n" &
                 "Set-Cookie: session=secret_client_a; Path=/\r\n" &
                 "Content-Length: " & $payload.len & "\r\n" &
                 "Connection: close\r\n\r\n" & payload
      client.send(resp)
    elif path == "/get-cookie":
      let payload = $(%*{"cookie": headers.getOrDefault("cookie", "")})
      let resp = "HTTP/1.1 200 OK\r\n" &
                 "Content-Type: application/json\r\n" &
                 "Content-Length: " & $payload.len & "\r\n" &
                 "Connection: close\r\n\r\n" & payload
      client.send(resp)
    elif path == "/hop-headers":
      let payload = "hop-ok"
      let resp = "HTTP/1.1 200 OK\r\n" &
                 "Connection: X-Hop-Secret, keep-alive\r\n" &
                 "X-Hop-Secret: should-be-stripped\r\n" &
                 "X-End-To-End: should-remain\r\n" &
                 "Content-Length: " & $payload.len & "\r\n" &
                 "Connection: close\r\n\r\n" & payload
      client.send(resp)
    else:
      let payload = "not found"
      let resp = "HTTP/1.1 404 Not Found\r\nContent-Length: " & $payload.len & "\r\nConnection: close\r\n\r\n" & payload
      client.send(resp)
  except CatchableError:
    discard
  finally:
    try: client.close() except CatchableError: discard

proc runUpstreamHttpServer(args: UpstreamServerArgs) {.thread.} =
  {.cast(gcsafe).}:
    var srv = newSocket()
    srv.setSockOpt(OptReuseAddr, true)
    srv.bindAddr(args.httpPort, "127.0.0.1")
    srv.listen()
    while true:
      var client: net.Socket
      try:
        srv.accept(client)
        handleUpstreamClient(client, args.httpPort, isTls = false)
      except CatchableError:
        break

proc runUpstreamHttpsServer(args: UpstreamServerArgs) {.thread.} =
  {.cast(gcsafe).}:
    let certPair = getOrCreateHostCert(args.caDir, "127.0.0.1")
    var srv = newSocket()
    srv.setSockOpt(OptReuseAddr, true)
    srv.bindAddr(args.httpsPort, "127.0.0.1")
    srv.listen()
    while true:
      var client: net.Socket
      try:
        srv.accept(client)
        let sslCtx = createServerSslContext(certPair)
        try:
          wrapConnectedSocket(sslCtx, client, handshakeAsServer, "127.0.0.1")
          handleUpstreamClient(client, args.httpsPort, isTls = true)
        finally:
          try: sslCtx.destroyContext() except CatchableError: discard
      except CatchableError:
        break

proc runProxyThread(args: ProxyServerArgs) {.thread.} =
  {.cast(gcsafe).}:
    runProxyServer(args.cfg)

suite "nimper-proxy: Forward Proxy & MITM CONNECT Tests":
  let httpUpstreamPort = Port(19180)
  let httpsUpstreamPort = Port(19443)
  let proxyPort = 19080
  let testCaDir = getTempDir() / "nimper_proxy_test_ca"

  ensureGlobalInit()
  discard ensureRootCa(testCaDir)
  discard getOrCreateHostCert(testCaDir, "127.0.0.1")

  var httpThread: Thread[UpstreamServerArgs]
  var httpsThread: Thread[UpstreamServerArgs]
  var proxyThread: Thread[ProxyServerArgs]

  let upArgs = UpstreamServerArgs(
    httpPort: httpUpstreamPort,
    httpsPort: httpsUpstreamPort,
    caDir: testCaDir
  )
  createThread(httpThread, runUpstreamHttpServer, upArgs)
  createThread(httpsThread, runUpstreamHttpsServer, upArgs)

  var proxyCfg = initDefaultProxyConfig()
  proxyCfg.bindAddr = "127.0.0.1"
  proxyCfg.port = proxyPort
  proxyCfg.defaultHeaders = true
  proxyCfg.followRedirects = false
  proxyCfg.verifySsl = false # Upstream test server uses self-signed test CA
  proxyCfg.caDir = testCaDir

  createThread(proxyThread, runProxyThread, ProxyServerArgs(cfg: proxyCfg))
  sleep(250)

  let proxyUrl = "http://127.0.0.1:" & $proxyPort
  let upstreamHttpBase = "http://127.0.0.1:" & $int(httpUpstreamPort)
  let upstreamHttpsBase = "https://127.0.0.1:" & $int(httpsUpstreamPort)
  const curlBin = when defined(windows): "curl.exe" else: "curl"

  test "Plain HTTP forward proxy injects default Firefox 155 fingerprint headers and strips X-Impersonate":
    let cmd = curlBin & " -sS -x " & quoteShell(proxyUrl) &
              " -H " & quoteShell("X-Custom-Header: hello-proxy") &
              " " & quoteShell(upstreamHttpBase & "/echo")
    let (outp, code) = execCmdEx(cmd)
    check code == 0
    let data = parseJson(outp)
    check data["scheme"].getStr() == "http"
    check data["method"].getStr() == "GET"
    check data["user_agent"].getStr().contains("Firefox/155")
    check data["custom_header"].getStr() == "hello-proxy"
    check data["impersonate_leaked"].getStr() == ""

  test "Per-request X-Impersonate header overrides browser target to Chrome 152":
    let cmd = curlBin & " -sS -x " & quoteShell(proxyUrl) &
              " -H " & quoteShell("X-Impersonate: chrome152") &
              " " & quoteShell(upstreamHttpBase & "/echo")
    let (outp, code) = execCmdEx(cmd)
    check code == 0
    let data = parseJson(outp)
    check data["user_agent"].getStr().contains("Chrome/152")
    check data["sec_ch_ua"].getStr().contains("152")
    check data["impersonate_leaked"].getStr() == ""

  test "POST request with JSON body via forward proxy":
    let cmd = curlBin & " -sS -X POST -x " & quoteShell(proxyUrl) &
              " -H " & quoteShell("X-Impersonate: safari270") &
              " -H " & quoteShell("Content-Type: application/json") &
              " -d " & quoteShell("""{"proxy":"nimper"}""") &
              " " & quoteShell(upstreamHttpBase & "/echo")
    let (outp, code) = execCmdEx(cmd)
    check code == 0
    let data = parseJson(outp)
    check data["method"].getStr() == "POST"
    check data["body"].getStr() == """{"proxy":"nimper"}"""
    check data["user_agent"].getStr().contains("Safari")

  test "X-Follow-Redirects is disabled by default (F-03)":
    let devNull = when defined(windows): "NUL" else: "/dev/null"
    # 1. Default followRedirects=false returns 302
    let cmdNoFollow = curlBin & " -sS -o " & devNull & " -w " & quoteShell("%{http_code}") & " -x " & quoteShell(proxyUrl) &
                      " " & quoteShell(upstreamHttpBase & "/redirect")
    let (codeStr1, exit1) = execCmdEx(cmdNoFollow)
    check exit1 == 0
    check codeStr1.strip() == "302"

    # 2. X-Follow-Redirects: true is ignored unless --allow-unsafe-headers is enabled
    let cmdFollow = curlBin & " -sS -o " & devNull & " -w " & quoteShell("%{http_code}") & " -x " & quoteShell(proxyUrl) &
                    " -H " & quoteShell("X-Follow-Redirects: true") &
                    " " & quoteShell(upstreamHttpBase & "/redirect")
    let (codeStr2, exit2) = execCmdEx(cmdFollow)
    check exit2 == 0
    check codeStr2.strip() == "302"

  test "HTTPS CONNECT MITM termination forwards via nimper with browser impersonation":
    # Test default Firefox 155 and inner -H 'X-Impersonate: chrome152' over HTTPS CONNECT
    let cmdFirefox = curlBin & " -sS -k -x " & quoteShell(proxyUrl) &
                     " -H " & quoteShell("X-Custom-Header: over-mitm-tls") &
                     " " & quoteShell(upstreamHttpsBase & "/echo")
    let (outFirefox, codeFirefox) = execCmdEx(cmdFirefox)
    check codeFirefox == 0
    let dataFirefox = parseJson(outFirefox)
    check dataFirefox["scheme"].getStr() == "https"
    check dataFirefox["user_agent"].getStr().contains("Firefox/155")
    check dataFirefox["custom_header"].getStr() == "over-mitm-tls"

    let cmdChrome = curlBin & " -sS -k -x " & quoteShell(proxyUrl) &
                    " -H " & quoteShell("X-Impersonate: chrome152") &
                    " " & quoteShell(upstreamHttpsBase & "/echo")
    let (outChrome, codeChrome) = execCmdEx(cmdChrome)
    check codeChrome == 0
    let dataChrome = parseJson(outChrome)
    check dataChrome["scheme"].getStr() == "https"
    check dataChrome["user_agent"].getStr().contains("Chrome/152")
    check dataChrome["sec_ch_ua"].getStr().contains("152")

  test "Range request forces Accept-Encoding: identity and streams first chunk immediately (Zero-Buffering TTFB)":
    let t0 = epochTime()
    var sock = newSocket()
    defer: sock.close()
    sock.connect("127.0.0.1", Port(proxyPort))
    let reqStr = "GET " & upstreamHttpBase & "/video.mp4 HTTP/1.1\r\n" &
                 "Host: 127.0.0.1:" & $int(httpUpstreamPort) & "\r\n" &
                 "Range: bytes=0-\r\n" &
                 "Accept-Encoding: gzip, deflate, br\r\n" &
                 "Connection: close\r\n\r\n"
    sock.send(reqStr)

    let statusLine = sock.recvLine()
    check statusLine.startsWith("HTTP/1.1 206 Partial Content")

    var headersMap = initTable[string, string]()
    while true:
      let line = sock.recvLine()
      if line == "\r\n" or line == "\n" or line == "":
        break
      let colon = line.find(':')
      if colon > 0:
        headersMap[line[0 ..< colon].strip().toLowerAscii()] = line[colon + 1 .. ^1].strip()

    # Verify compression was suppressed on Range request and Content-Length / Content-Range preserved
    check headersMap.getOrDefault("x-upstream-accept-encoding", "") == "identity"
    check headersMap.getOrDefault("content-length", "") == $(65536 * 50)
    check headersMap.getOrDefault("content-range", "").startsWith("bytes 0-")

    # Read first 32 KB (MPV probe) and verify TTFB is sub-second (full 50-chunk stream would take >2.0s)
    var probeBuf = newString(32768)
    let got = sock.recv(addr probeBuf[0], 32768)
    let ttfb = epochTime() - t0
    echo "Range streaming TTFB for first 32KB: ", formatFloat(ttfb * 1000, ffDecimal, 1), " ms (full stream duration: 2000 ms)"
    check got == 32768
    check ttfb < 0.8

    # Close client socket immediately (simulating MPV seek abort)
    sock.close()
    sleep(600)

    # Verify upstream transfer was aborted early instead of downloading all 50 chunks
    let sentChunks = upstreamChunksSentAfterAbort.load()
    echo "Upstream chunks sent before abort propagation: ", sentChunks, " / 50"
    check sentChunks < 25

  test "HTTP 416 Range Not Satisfiable returns proper status reason":
    var sock = newSocket()
    defer: sock.close()
    sock.connect("127.0.0.1", Port(proxyPort))
    let reqStr = "GET " & upstreamHttpBase & "/video.mp4 HTTP/1.1\r\n" &
                 "Host: 127.0.0.1:" & $int(httpUpstreamPort) & "\r\n" &
                 "Range: bytes=999999999-\r\n" &
                 "Connection: close\r\n\r\n"
    sock.send(reqStr)
    let statusLine = sock.recvLine()
    check statusLine.strip() == "HTTP/1.1 416 Range Not Satisfiable"

  test "CLI parser supports both space-separated and inline option values":
    let parsed1 = parseCliConfig(@["-p", "9090", "-w", "16", "-t", "chrome152_macos", "-v"])
    check parsed1.port == 9090
    check parsed1.workerThreads == 16
    check parsed1.target == "chrome152_macos"
    check parsed1.verbose == true

    let parsed2 = parseCliConfig(@["--port=9091", "--workers:24", "--default-headers=false"])
    check parsed2.port == 9091
    check parsed2.workerThreads == 24
    check parsed2.defaultHeaders == false

  test "F-01: Upstream Set-Cookie does not leak across separate proxy clients":
    # Client A receives Set-Cookie from upstream
    let cmdA = curlBin & " -sS -x " & quoteShell(proxyUrl) &
               " " & quoteShell(upstreamHttpBase & "/set-cookie")
    let (outA, codeA) = execCmdEx(cmdA)
    check codeA == 0
    check parseJson(outA)["ok"].getBool() == true

    # Client B sends several requests to cover worker pool threads and must never inherit Client A's cookie
    for _ in 0 ..< 6:
      let cmdB = curlBin & " -sS -x " & quoteShell(proxyUrl) &
                 " " & quoteShell(upstreamHttpBase & "/get-cookie")
      let (outB, codeB) = execCmdEx(cmdB)
      check codeB == 0
      check parseJson(outB)["cookie"].getStr() == ""

  test "F-02: Non-loopback bind requires auth unless allowUnauthenticated is set":
    var cfg = initDefaultProxyConfig()
    cfg.bindAddr = "0.0.0.0"
    cfg.authCredentials = ""
    cfg.allowUnauthenticated = false
    expect ValueError:
      validateProxyConfig(cfg)

    cfg.authCredentials = "alice:secret"
    validateProxyConfig(cfg)

    cfg.authCredentials = ""
    cfg.allowUnauthenticated = true
    validateProxyConfig(cfg)

    cfg.bindAddr = "127.0.0.1"
    cfg.allowUnauthenticated = false
    validateProxyConfig(cfg)

  test "F-02: Proxy-Authorization enforces 407 on missing or invalid credentials":
    let authProxyPort = 19081
    var authCfg = initDefaultProxyConfig()
    authCfg.bindAddr = "127.0.0.1"
    authCfg.port = authProxyPort
    authCfg.verifySsl = false
    authCfg.caDir = testCaDir
    authCfg.authCredentials = "alice:s3cr3t!"
    authCfg.workerThreads = 2
    var authThread: Thread[ProxyServerArgs]
    createThread(authThread, runProxyThread, ProxyServerArgs(cfg: authCfg))
    sleep(200)

    # 1. Missing Proxy-Authorization -> 407 with Proxy-Authenticate header
    block:
      var sock = newSocket()
      defer: sock.close()
      sock.connect("127.0.0.1", Port(authProxyPort))
      sock.send("GET " & upstreamHttpBase & "/echo HTTP/1.1\r\nHost: 127.0.0.1:" & $int(httpUpstreamPort) & "\r\nConnection: close\r\n\r\n")
      let statusLine = sock.recvLine()
      check statusLine.startsWith("HTTP/1.1 407 Proxy Authentication Required")
      var sawChallenge = false
      while true:
        let line = sock.recvLine()
        if line == "\r\n" or line == "\n" or line == "":
          break
        if line.toLowerAscii().startsWith("proxy-authenticate: basic"):
          sawChallenge = true
      check sawChallenge

    # 2. Wrong credentials -> 407
    block:
      var sock = newSocket()
      defer: sock.close()
      sock.connect("127.0.0.1", Port(authProxyPort))
      let badAuth = encode("alice:wrong")
      sock.send("GET " & upstreamHttpBase & "/echo HTTP/1.1\r\nHost: 127.0.0.1:" & $int(httpUpstreamPort) & "\r\nProxy-Authorization: Basic " & badAuth & "\r\nConnection: close\r\n\r\n")
      let statusLine = sock.recvLine()
      check statusLine.startsWith("HTTP/1.1 407 Proxy Authentication Required")

    # 3. Valid credentials -> 200
    block:
      var sock = newSocket()
      defer: sock.close()
      sock.connect("127.0.0.1", Port(authProxyPort))
      let goodAuth = encode("alice:s3cr3t!")
      sock.send("GET " & upstreamHttpBase & "/echo HTTP/1.1\r\nHost: 127.0.0.1:" & $int(httpUpstreamPort) & "\r\nProxy-Authorization: Basic " & goodAuth & "\r\nConnection: close\r\n\r\n")
      let statusLine = sock.recvLine()
      check statusLine.startsWith("HTTP/1.1 200 OK")

  test "F-03: Security-sensitive header overrides are gated and cannot weaken operator controls":
    var base = initDefaultProxyConfig()
    base.verifySsl = true
    base.safeRedirects = true
    base.followRedirects = false
    base.upstreamProxy = "http://corp-proxy:3128"
    base.allowUnsafeHeaders = false

    let ov = extractOverridesFromHeaders(@[
      ("X-Verify-Ssl", "false"),
      ("X-Safe-Redirects", "false"),
      ("X-Follow-Redirects", "true"),
      ("X-Proxy", "socks5://attacker:1080"),
      ("X-Timeout-Ms", "999999999")
    ])
    let r1 = resolveRequestConfig(base, ov)
    check r1.verifySsl == true
    check r1.safeRedirects == true
    check r1.followRedirects == false
    check r1.upstreamProxy == "http://corp-proxy:3128"
    check r1.timeoutMs == MaxRequestTimeoutMs

    # Even with allowUnsafeHeaders=true, operator verifySsl/safeRedirects cannot be weakened
    base.allowUnsafeHeaders = true
    let r2 = resolveRequestConfig(base, ov)
    check r2.verifySsl == true
    check r2.safeRedirects == true
    check r2.followRedirects == true
    check r2.upstreamProxy == "socks5://attacker:1080"

    let ovLowTimeout = extractOverridesFromHeaders(@[("X-Timeout-Ms", "5")])
    check resolveRequestConfig(base, ovLowTimeout).timeoutMs == MinRequestTimeoutMs

  test "F-04: Oversized Content-Length returns 413 without OOM and excessive headers return 431":
    block:
      var sock = newSocket()
      defer: sock.close()
      sock.connect("127.0.0.1", Port(proxyPort))
      sock.send("POST " & upstreamHttpBase & "/echo HTTP/1.1\r\n" &
                "Host: 127.0.0.1:" & $int(httpUpstreamPort) & "\r\n" &
                "Content-Length: 999999999999\r\n" &
                "Connection: close\r\n\r\n")
      let statusLine = sock.recvLine()
      check statusLine.startsWith("HTTP/1.1 413 Payload Too Large")

    block:
      var sock = newSocket()
      defer: sock.close()
      sock.connect("127.0.0.1", Port(proxyPort))
      var req = "GET " & upstreamHttpBase & "/echo HTTP/1.1\r\nHost: 127.0.0.1:" & $int(httpUpstreamPort) & "\r\n"
      for i in 0 ..< (MaxHeaderCount + 5):
        req.add("X-Flood-" & $i & ": v\r\n")
      req.add("Connection: close\r\n\r\n")
      sock.send(req)
      let statusLine = sock.recvLine()
      check statusLine.startsWith("HTTP/1.1 431 Request Header Fields Too Large")

  test "F-06 & F-09: Hostname SAN injection, port validation, IPv6 authority, and bounded cert cache":
    check isValidHostTarget("example.com")
    check isValidHostTarget("sub-1.example.co.uk")
    check isValidHostTarget("127.0.0.1")
    check isValidHostTarget("::1")
    check not isValidHostTarget("evil.com,DNS:bank.com")
    check not isValidHostTarget("127.0.0.1,IP:10.0.0.1")
    check not isValidHostTarget("foo/bar")
    check not isValidHostTarget("-bad.example.com")
    check not isValidHostTarget("a..b.com")

    expect CertError:
      discard getOrCreateHostCert(testCaDir, "evil.com,DNS:bank.com")

    # Collision-free filenames
    check sanitizeHostFilename("a_b") != sanitizeHostFilename("a:b")
    check sanitizeHostFilename("a/b") != sanitizeHostFilename("a_b")

    # IPv6 authority formatting & port validation
    let (h6, p6, ok6) = parseConnectAuthority("[::1]:8443")
    check ok6 and h6 == "::1" and p6 == 8443
    check formatAuthority(h6, p6, 443) == "[::1]:8443"
    check formatAuthority("::1", 443, 443) == "[::1]"

    let (_, _, badPortHigh) = parseConnectAuthority("example.com:99999")
    check not badPortHigh
    let (_, _, badPortZero) = parseConnectAuthority("example.com:0")
    check not badPortZero
    let (_, _, badPortAlpha) = parseConnectAuthority("example.com:abc")
    check not badPortAlpha

    # End-to-end CONNECT rejects SAN injection and invalid port with 400
    for target in ["evil.com,DNS:bank.com:443", "example.com:99999"]:
      var sock = newSocket()
      defer: sock.close()
      sock.connect("127.0.0.1", Port(proxyPort))
      sock.send("CONNECT " & target & " HTTP/1.1\r\nHost: " & target & "\r\n\r\n")
      let statusLine = sock.recvLine()
      check statusLine.startsWith("HTTP/1.1 400 Bad Request")

    # Bounded disk cache eviction
    let boundedCaDir = getTempDir() / "nimper_proxy_test_bounded_ca"
    if dirExists(boundedCaDir):
      removeDir(boundedCaDir)
    discard ensureRootCa(boundedCaDir)
    for i in 1 .. 5:
      discard getOrCreateHostCert(boundedCaDir, "host" & $i & ".example.test", maxCachedCerts = 3)
    var crtCount = 0
    for kind, path in walkDir(boundedCaDir / "hosts"):
      if kind == pcFile and path.endsWith(".crt"):
        inc crtCount
    check crtCount <= 3
    removeDir(boundedCaDir)

  test "F-07: MITM CONNECT rejects authority mismatch and scheme downgrade with 421":
    let reqDowngrade = ParsedHttpRequest(
      httpMethod: "GET",
      rawTarget: "http://example.com/secret",
      httpVersion: "HTTP/1.1",
      headers: @[("Host", "example.com")]
    )
    let (_, st1) = buildMitmTargetUrl(reqDowngrade, "example.com")
    check st1 == 421

    let reqMismatch = ParsedHttpRequest(
      httpMethod: "GET",
      rawTarget: "/secret",
      httpVersion: "HTTP/1.1",
      headers: @[("Host", "other.example.com")]
    )
    let (_, st2) = buildMitmTargetUrl(reqMismatch, "example.com")
    check st2 == 421

    let reqOk = ParsedHttpRequest(
      httpMethod: "GET",
      rawTarget: "/ok",
      httpVersion: "HTTP/1.1",
      headers: @[("Host", "example.com:443")]
    )
    let (u3, st3) = buildMitmTargetUrl(reqOk, "example.com")
    check st3 == 0 and u3 == "https://example.com/ok"

  test "F-08: Request smuggling rejected with 400 and Connection-nominated hop headers stripped":
    # Conflicting Content-Length
    block:
      var sock = newSocket()
      defer: sock.close()
      sock.connect("127.0.0.1", Port(proxyPort))
      sock.send("POST " & upstreamHttpBase & "/echo HTTP/1.1\r\n" &
                "Host: 127.0.0.1:" & $int(httpUpstreamPort) & "\r\n" &
                "Content-Length: 5\r\n" &
                "Content-Length: 10\r\n" &
                "Connection: close\r\n\r\n12345")
      check sock.recvLine().startsWith("HTTP/1.1 400 Bad Request")

    # Simultaneous Transfer-Encoding and Content-Length
    block:
      var sock = newSocket()
      defer: sock.close()
      sock.connect("127.0.0.1", Port(proxyPort))
      sock.send("POST " & upstreamHttpBase & "/echo HTTP/1.1\r\n" &
                "Host: 127.0.0.1:" & $int(httpUpstreamPort) & "\r\n" &
                "Transfer-Encoding: chunked\r\n" &
                "Content-Length: 5\r\n" &
                "Connection: close\r\n\r\n0\r\n\r\n")
      check sock.recvLine().startsWith("HTTP/1.1 400 Bad Request")

    # Response header sanitization & Connection-nominated hop-by-hop stripping
    check sanitizeHeaderValue("ok\r\nInjected: evil") == "okInjected: evil"
    check not isValidHeaderName("Bad Name")
    check not isValidHeaderName("Bad\r\nName")

    block:
      var sock = newSocket()
      defer: sock.close()
      sock.connect("127.0.0.1", Port(proxyPort))
      sock.send("GET " & upstreamHttpBase & "/hop-headers HTTP/1.1\r\n" &
                "Host: 127.0.0.1:" & $int(httpUpstreamPort) & "\r\n" &
                "Connection: close\r\n\r\n")
      check sock.recvLine().startsWith("HTTP/1.1 200 OK")
      var seenHopSecret = false
      var seenEndToEnd = false
      while true:
        let line = sock.recvLine()
        if line == "\r\n" or line == "\n" or line == "":
          break
        let lower = line.toLowerAscii()
        if lower.startsWith("x-hop-secret:"):
          seenHopSecret = true
        if lower.startsWith("x-end-to-end:"):
          seenEndToEnd = true
      check not seenHopSecret
      check seenEndToEnd

  test "F-10: Cert CA rotation invalidates cache, status JSON escapes quotes, CLI rejects bad int":
    # CA rotation invalidates cached leaf cert
    let rotCaDir = getTempDir() / "nimper_proxy_test_rot_ca"
    if dirExists(rotCaDir):
      removeDir(rotCaDir)
    discard ensureRootCa(rotCaDir)
    let firstPair = getOrCreateHostCert(rotCaDir, "rotate.example.test")
    let firstPem = readFile(firstPair.certPath)
    removeFile(rotCaDir / "ca.crt")
    removeFile(rotCaDir / "ca.key")
    discard ensureRootCa(rotCaDir)
    let secondPair = getOrCreateHostCert(rotCaDir, "rotate.example.test")
    let secondPem = readFile(secondPair.certPath)
    check firstPem != secondPem
    removeDir(rotCaDir)

    # /__nimper_proxy/status returns valid JSON
    block:
      var sock = newSocket()
      defer: sock.close()
      sock.connect("127.0.0.1", Port(proxyPort))
      sock.send("GET /__nimper_proxy/status HTTP/1.1\r\nHost: 127.0.0.1:" & $proxyPort & "\r\nConnection: close\r\n\r\n")
      check sock.recvLine().startsWith("HTTP/1.1 200 OK")
      while true:
        let line = sock.recvLine()
        if line == "\r\n" or line == "\n" or line == "":
          break
      let body = sock.recvLine()
      let j = parseJson(body)
      check j["status"].getStr() == "ok"

    # CLI parser raises descriptive ValueError on non-numeric int args
    expect ValueError:
      discard parseCliConfig(@["--port", "notanumber"])
    expect ValueError:
      discard parseCliConfig(@["-w", "abc"])
    expect ValueError:
      discard parseCliConfig(@["--timeout", "xyz"])

  test "Keep-alive reactor prevents worker starvation for both HTTP and HTTPS MITM tunnels":
    let reactorProxyPort = 19082
    var rCfg = initDefaultProxyConfig()
    rCfg.bindAddr = "127.0.0.1"
    rCfg.port = reactorProxyPort
    rCfg.workerThreads = 2 # Tiny 2-worker pool
    rCfg.verifySsl = false
    rCfg.caDir = testCaDir
    rCfg.clientReadTimeoutMs = 10_000
    var rThread: Thread[ProxyServerArgs]
    createThread(rThread, runProxyThread, ProxyServerArgs(cfg: rCfg))
    sleep(200)

    proc drainHttpResp(s: net.Socket): string =
      result = s.recvLine()
      var cLen = 0
      while true:
        let l = s.recvLine()
        if l == "\r\n" or l == "\n" or l.len == 0:
          break
        let c = l.find(':')
        if c > 0 and cmpIgnoreCase(l[0 ..< c].strip(), "content-length") == 0:
          cLen = parseInt(l[c + 1 .. ^1].strip())
      if cLen > 0:
        discard s.recv(cLen)

    # Open 4 idle plain-HTTP keep-alive sockets (2x the 2-worker pool)
    var idleHttpSocks: seq[net.Socket] = @[]
    for _ in 0 ..< 4:
      var s = newSocket()
      s.connect("127.0.0.1", Port(reactorProxyPort))
      s.send("GET " & upstreamHttpBase & "/echo HTTP/1.1\r\n" &
             "Host: 127.0.0.1:" & $int(httpUpstreamPort) & "\r\n" &
             "Connection: keep-alive\r\n\r\n")
      check drainHttpResp(s).startsWith("HTTP/1.1 200 OK")
      idleHttpSocks.add(s)

    # Open 3 idle HTTPS MITM keep-alive tunnels on the same 2-worker pool
    var idleTlsSocks: seq[net.Socket] = @[]
    var idleTlsCtxs: seq[SslContext] = @[]
    let httpsAuth = "127.0.0.1:" & $int(httpsUpstreamPort)
    for _ in 0 ..< 3:
      var s = newSocket()
      var ctx = newContext(verifyMode = CVerifyNone)
      s.connect("127.0.0.1", Port(reactorProxyPort))
      s.send("CONNECT " & httpsAuth & " HTTP/1.1\r\nHost: " & httpsAuth & "\r\n\r\n")
      check s.recvLine().startsWith("HTTP/1.1 200")
      while true:
        let l = s.recvLine()
        if l == "\r\n" or l == "\n" or l.len == 0:
          break
      wrapConnectedSocket(ctx, s, handshakeAsClient, "127.0.0.1")
      s.send("GET /echo HTTP/1.1\r\nHost: " & httpsAuth & "\r\nConnection: keep-alive\r\n\r\n")
      check drainHttpResp(s).startsWith("HTTP/1.1 200 OK")
      idleTlsSocks.add(s)
      idleTlsCtxs.add(ctx)

    defer:
      for s in idleHttpSocks:
        try: s.close() except CatchableError: discard
      for s in idleTlsSocks:
        try: s.close() except CatchableError: discard
      for c in idleTlsCtxs:
        try: c.destroyContext() except CatchableError: discard

    # Give the workers a moment to park all 7 idle sockets in epoll
    sleep(50)

    # Now send a brand-new request on the 2-worker proxy while all 7 keep-alive sockets sit idle
    let t0 = epochTime()
    block:
      var fresh = newSocket()
      defer: fresh.close()
      fresh.connect("127.0.0.1", Port(reactorProxyPort))
      fresh.send("GET " & upstreamHttpBase & "/echo HTTP/1.1\r\n" &
                 "Host: 127.0.0.1:" & $int(httpUpstreamPort) & "\r\n" &
                 "Connection: close\r\n\r\n")
      check drainHttpResp(fresh).startsWith("HTTP/1.1 200 OK")
    let elapsed = epochTime() - t0
    check elapsed < 1.0

    # Verify parked plain HTTP and parked HTTPS MITM sockets resume cleanly on a second request
    idleHttpSocks[0].send("GET " & upstreamHttpBase & "/echo HTTP/1.1\r\n" &
                          "Host: 127.0.0.1:" & $int(httpUpstreamPort) & "\r\n" &
                          "Connection: close\r\n\r\n")
    check drainHttpResp(idleHttpSocks[0]).startsWith("HTTP/1.1 200 OK")

    idleTlsSocks[0].send("GET /echo HTTP/1.1\r\nHost: " & httpsAuth & "\r\nConnection: close\r\n\r\n")
    check drainHttpResp(idleTlsSocks[0]).startsWith("HTTP/1.1 200 OK")

  test "Cached SslContext reuse and large POST body zero-copy read":
    # Cached SslContext returns valid independent contexts and cleans up cleanly
    let ctx1 = getOrCreateServerSslContext(testCaDir, "127.0.0.1")
    let ctx2 = getOrCreateServerSslContext(testCaDir, "127.0.0.1")
    check ctx1 != nil and ctx2 != nil
    ctx1.destroyContext()
    ctx2.destroyContext()

    # 256 KiB POST body integrity via zero-copy readBoundedExact
    let bigBody = repeat('Z', 256 * 1024)
    var sock = newSocket()
    defer: sock.close()
    sock.connect("127.0.0.1", Port(proxyPort))
    sock.send("POST " & upstreamHttpBase & "/echo HTTP/1.1\r\n" &
              "Host: 127.0.0.1:" & $int(httpUpstreamPort) & "\r\n" &
              "Content-Length: " & $bigBody.len & "\r\n" &
              "Connection: close\r\n\r\n")
    var sent = 0
    while sent < bigBody.len:
      let n = sock.send(unsafeAddr bigBody[sent], bigBody.len - sent)
      check n > 0
      sent += n
    check sock.recvLine().startsWith("HTTP/1.1 200 OK")
    var cLen = 0
    while true:
      let l = sock.recvLine()
      if l == "\r\n" or l == "\n" or l.len == 0:
        break
      let c = l.find(':')
      if c > 0 and cmpIgnoreCase(l[0 ..< c].strip(), "content-length") == 0:
        cLen = parseInt(l[c + 1 .. ^1].strip())
    var respBody = newString(cLen)
    var gotTotal = 0
    while gotTotal < cLen:
      let got = sock.recv(addr respBody[gotTotal], cLen - gotTotal)
      check got > 0
      gotTotal += got
    let data = parseJson(respBody)
    check data["body"].getStr().len == bigBody.len
    check data["body"].getStr()[0] == 'Z' and data["body"].getStr()[^1] == 'Z'
