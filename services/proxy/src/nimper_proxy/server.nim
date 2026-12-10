#
#          nimper-proxy — Multi-threaded HTTP & HTTPS (MITM CONNECT) Forward Proxy Server
#

import std/[net, nativesockets, strutils, httpcore, locks, json, os, base64, sets]
when defined(windows):
  import std/winlean
else:
  import std/posix
import nimper
import ./[config, certs]

const
  MaxSocketQueueCapacity = 4096
  StreamBufferSize = 65536
  MaxHeaderCount* = 128
  MaxHeaderLineBytes* = 8192
  MaxTotalHeaderBytes* = 65536
  BodyReadChunkSize = 65536

type
  ReadReqStatus* = enum
    rrOk
    rrEof
    rrBadRequest
    rrPayloadTooLarge
    rrHeadersTooLarge
    rrTimeout

  ParsedHttpRequest* = object
    httpMethod*: string
    rawTarget*: string
    httpVersion*: string
    headers*: seq[(string, string)]
    body*: string
    keepAlive*: bool

  SocketQueue = object
    lock: Lock
    notEmpty: Cond
    notFull: Cond
    buf: array[MaxSocketQueueCapacity, SocketHandle]
    head: int
    tail: int
    count: int

  WorkerThreadArgs = object
    workerId: int
    cfg: ProxyConfig
    queue: ptr SocketQueue
    shareHandle: PSH

var logLock: Lock
initLock(logLock)

proc logInfo*(verbose: bool, msg: string) =
  if verbose:
    acquire(logLock)
    defer: release(logLock)
    echo "[nimper-proxy] ", msg

proc logError*(msg: string) =
  acquire(logLock)
  defer: release(logLock)
  stderr.writeLine("[nimper-proxy ERROR] " & msg)

proc httpStatusReason*(code: int): string =
  case code
  of 100: "Continue"
  of 101: "Switching Protocols"
  of 200: "OK"
  of 201: "Created"
  of 202: "Accepted"
  of 204: "No Content"
  of 206: "Partial Content"
  of 301: "Moved Permanently"
  of 302: "Found"
  of 303: "See Other"
  of 304: "Not Modified"
  of 307: "Temporary Redirect"
  of 308: "Permanent Redirect"
  of 400: "Bad Request"
  of 401: "Unauthorized"
  of 403: "Forbidden"
  of 404: "Not Found"
  of 405: "Method Not Allowed"
  of 407: "Proxy Authentication Required"
  of 408: "Request Timeout"
  of 412: "Precondition Failed"
  of 413: "Payload Too Large"
  of 414: "URI Too Long"
  of 415: "Unsupported Media Type"
  of 416: "Range Not Satisfiable"
  of 421: "Misdirected Request"
  of 422: "Unprocessable Entity"
  of 429: "Too Many Requests"
  of 431: "Request Header Fields Too Large"
  of 500: "Internal Server Error"
  of 502: "Bad Gateway"
  of 503: "Service Unavailable"
  of 504: "Gateway Timeout"
  else: "OK"

proc toHexLower(n: int): string =
  const digits = "0123456789abcdef"
  if n <= 0:
    return "0"
  var val = n
  var tmp = ""
  while val > 0:
    tmp.add(digits[val and 0xF])
    val = val shr 4
  result = newString(tmp.len)
  for i in 0 ..< tmp.len:
    result[i] = tmp[tmp.len - 1 - i]

proc isClientDisconnected*(sock: net.Socket): bool =
  ## Non-blocking check whether the downstream client closed or reset the TCP connection.
  ## Uses `selectRead(0)` + `recv(..., MSG_PEEK)` so pipelined requests are never consumed.
  let fd = sock.getFd()
  if fd == osInvalidSocket:
    return true
  var readFds = @[fd]
  try:
    if selectRead(readFds, 0) > 0:
      var dummy: char = '\0'
      when defined(windows):
        let n = winlean.recv(fd, addr dummy, 1, MSG_PEEK)
        if n == 0:
          return true
        elif n < 0:
          let err = osLastError().int32
          if err != WSAEWOULDBLOCK and err != WSAEINTR:
            return true
      else:
        let n = posix.recv(fd, addr dummy, 1, posix.MSG_PEEK)
        if n == 0:
          return true
        elif n < 0:
          let err = osLastError().int32
          if err != EWOULDBLOCK and err != EAGAIN and err != EINTR:
            return true
  except CatchableError:
    return true
  return false

proc sendAll*(sock: net.Socket, data: pointer, totalLen: int): bool =
  ## Writes `totalLen` raw bytes from `data` to `sock` without heap copies or busy-spinning.
  ## Returns `false` immediately if the client disconnects.
  if totalLen <= 0:
    return true
  let fd = sock.getFd()
  if fd == osInvalidSocket:
    return false
  let baseAddr = cast[uint](data)
  var written = 0
  var waitSlices = 0
  const maxWaitSlices = 240 # 240 * 250ms = 60s max downstream ZeroWindow backpressure stall

  while written < totalLen:
    let chunkPtr = cast[pointer](baseAddr + uint(written))
    let remaining = totalLen - written
    var sent = 0
    try:
      sent = sock.send(chunkPtr, remaining)
    except CatchableError:
      return false

    if sent > 0:
      written += sent
      waitSlices = 0
    elif sent == 0:
      return false
    else:
      let err = osLastError().int32
      when defined(windows):
        let isWouldBlock = (err == WSAEWOULDBLOCK or err == WSAEINTR)
      else:
        let isWouldBlock = (err == EWOULDBLOCK or err == EAGAIN or err == EINTR)
      if not isWouldBlock:
        return false
      if isClientDisconnected(sock):
        return false
      inc(waitSlices)
      if waitSlices > maxWaitSlices:
        return false
      var writeFds = @[fd]
      try:
        discard selectWrite(writeFds, 250)
      except CatchableError:
        return false
      if isClientDisconnected(sock):
        return false
  return true

proc sendString(sock: net.Socket, s: string): bool {.inline.} =
  if s.len == 0:
    return true
  sendAll(sock, unsafeAddr s[0], s.len)

proc applyClientSocketTimeouts(sock: net.Socket, timeoutMs: int) =
  ## Applies OS-level SO_RCVTIMEO and SO_SNDTIMEO so idle clients and stalled TLS handshakes
  ## cannot permanently block worker threads.
  let fd = sock.getFd()
  if fd == osInvalidSocket or timeoutMs <= 0:
    return
  when defined(windows):
    const
      WinSoSndTimeo = 0x1005.cint
      WinSoRcvTimeo = 0x1006.cint
    var tv: int32 = int32(timeoutMs)
    discard setsockopt(fd, SOL_SOCKET, WinSoRcvTimeo, addr tv, SockLen(sizeof(tv)))
    discard setsockopt(fd, SOL_SOCKET, WinSoSndTimeo, addr tv, SockLen(sizeof(tv)))
  else:
    var tv: Timeval
    tv.tv_sec = posix.Time(timeoutMs div 1000)
    tv.tv_usec = posix.Suseconds((timeoutMs mod 1000) * 1000)
    discard setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, addr tv, SockLen(sizeof(tv)))
    discard setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, addr tv, SockLen(sizeof(tv)))

proc isValidHeaderName*(name: string): bool =
  ## Validates an HTTP header field-name per RFC 9110 tchar token syntax.
  if name.len == 0:
    return false
  for ch in name:
    if ch notin {'a'..'z', 'A'..'Z', '0'..'9', '!', '#', '$', '%', '&', '\'',
                 '*', '+', '-', '.', '^', '_', '`', '|', '~'}:
      return false
  return true

proc sanitizeHeaderValue*(val: string): string =
  ## Strips CR, LF, and NUL characters to prevent HTTP/1.1 response splitting.
  result = newStringOfCap(val.len)
  for ch in val:
    if ch != '\r' and ch != '\n' and ch != '\0':
      result.add(ch)

proc isAsciiDigits*(s: string): bool =
  if s.len == 0:
    return false
  for ch in s:
    if ch notin {'0'..'9'}:
      return false
  return true

proc constantTimeEquals(a, b: string): bool =
  if a.len != b.len:
    return false
  var diff = 0'u8
  for i in 0 ..< a.len:
    diff = diff or (uint8(a[i]) xor uint8(b[i]))
  return diff == 0'u8

proc checkProxyAuth*(headers: openArray[(string, string)], expectedCredentials: string): bool =
  ## Verifies HTTP Basic `Proxy-Authorization` against `expectedCredentials` ("user:pass").
  if expectedCredentials.len == 0:
    return true
  for (k, v) in headers:
    if cmpIgnoreCase(k, "proxy-authorization") == 0:
      let stripped = v.strip()
      if stripped.len >= 6 and cmpIgnoreCase(stripped[0 ..< 6], "basic ") == 0:
        let b64 = stripped[6 .. ^1].strip()
        try:
          let decoded = decode(b64)
          if constantTimeEquals(decoded, expectedCredentials):
            return true
        except CatchableError:
          return false
  return false

proc readBoundedExact(
  sock: net.Socket,
  length: int,
  maxBodyBytes: int,
  timeoutMs: int,
  outBody: var string
): ReadReqStatus =
  if length < 0:
    return rrBadRequest
  if length > maxBodyBytes:
    return rrPayloadTooLarge
  if length == 0:
    return rrOk

  var buf = newString(min(BodyReadChunkSize, length))
  var remaining = length
  while remaining > 0:
    let toRead = min(buf.len, remaining)
    var got = 0
    try:
      got = sock.recv(addr buf[0], toRead, timeout = timeoutMs)
    except TimeoutError:
      return rrTimeout
    except CatchableError:
      return rrBadRequest
    if got <= 0:
      return rrBadRequest
    outBody.add(buf[0 ..< got])
    remaining -= got
  return rrOk

proc readBoundedChunkedBody(
  sock: net.Socket,
  maxBodyBytes: int,
  timeoutMs: int,
  outBody: var string
): ReadReqStatus =
  var chunkCount = 0
  while true:
    var sizeLine = ""
    try:
      sizeLine = sock.recvLine(timeout = timeoutMs, maxLength = MaxHeaderLineBytes)
    except TimeoutError:
      return rrTimeout
    except CatchableError:
      return rrBadRequest

    if sizeLine.len == 0:
      return rrBadRequest
    if sizeLine.len >= MaxHeaderLineBytes:
      return rrHeadersTooLarge
    if sizeLine == "\r\n" or sizeLine == "\n":
      return rrBadRequest

    var cleanSize = sizeLine.strip()
    let semi = cleanSize.find(';')
    if semi >= 0:
      cleanSize = cleanSize[0 ..< semi].strip()
    if cleanSize.len == 0 or cleanSize.len > 16:
      return rrBadRequest
    for ch in cleanSize:
      if ch notin HexDigits:
        return rrBadRequest

    var chunkLen = 0
    try:
      chunkLen = parseHexInt(cleanSize)
    except CatchableError:
      return rrBadRequest
    if chunkLen < 0:
      return rrBadRequest

    if chunkLen == 0:
      # Read trailing headers until empty line with strict bounds
      var trailerCount = 0
      while true:
        var trailer = ""
        try:
          trailer = sock.recvLine(timeout = timeoutMs, maxLength = MaxHeaderLineBytes)
        except TimeoutError:
          return rrTimeout
        except CatchableError:
          return rrBadRequest
        if trailer.len == 0:
          return rrBadRequest
        if trailer.len >= MaxHeaderLineBytes:
          return rrHeadersTooLarge
        if trailer == "\r\n" or trailer == "\n":
          return rrOk
        inc trailerCount
        if trailerCount > MaxHeaderCount:
          return rrHeadersTooLarge

    if chunkLen > maxBodyBytes - outBody.len:
      return rrPayloadTooLarge

    let dataStatus = readBoundedExact(sock, chunkLen, maxBodyBytes - outBody.len, timeoutMs, outBody)
    if dataStatus != rrOk:
      return dataStatus

    # Consume and validate trailing CRLF after chunk data
    var term = ""
    try:
      term = sock.recvLine(timeout = timeoutMs, maxLength = 16)
    except TimeoutError:
      return rrTimeout
    except CatchableError:
      return rrBadRequest
    if term != "\r\n" and term != "\n":
      return rrBadRequest

    inc chunkCount
    if chunkCount > 65536:
      return rrPayloadTooLarge

proc readHttpRequest*(
  sock: net.Socket,
  parsed: var ParsedHttpRequest,
  maxBodyBytes: int = DefaultMaxBodyBytes,
  timeoutMs: int = DefaultClientReadTimeoutMs
): ReadReqStatus =
  ## Reads and strictly validates a single HTTP/1.x request from buffered `sock`.
  var reqLine = ""
  try:
    reqLine = sock.recvLine(timeout = timeoutMs, maxLength = MaxHeaderLineBytes)
  except TimeoutError:
    return rrTimeout
  except CatchableError:
    return rrEof

  if reqLine.len == 0:
    return rrEof
  if reqLine.len >= MaxHeaderLineBytes:
    return rrHeadersTooLarge
  if reqLine == "\r\n" or reqLine == "\n":
    return rrBadRequest

  let parts = reqLine.strip().splitWhitespace()
  if parts.len < 2 or parts.len > 3:
    return rrBadRequest

  let meth = parts[0].toUpperAscii()
  if not isValidHeaderName(meth):
    return rrBadRequest
  let ver = if parts.len == 3: parts[2] else: "HTTP/1.1"
  if ver != "HTTP/1.1" and ver != "HTTP/1.0":
    return rrBadRequest

  parsed.httpMethod = meth
  parsed.rawTarget = parts[1]
  parsed.httpVersion = ver
  parsed.headers = @[]
  parsed.body = ""
  parsed.keepAlive = parsed.httpVersion == "HTTP/1.1"

  var hasContentLength = false
  var contentLength = 0
  var hasTransferEncoding = false
  var isChunked = false
  var totalHeaderBytes = reqLine.len

  while true:
    var line = ""
    try:
      line = sock.recvLine(timeout = timeoutMs, maxLength = MaxHeaderLineBytes)
    except TimeoutError:
      return rrTimeout
    except CatchableError:
      return rrBadRequest

    if line.len == 0:
      return rrBadRequest
    if line.len >= MaxHeaderLineBytes:
      return rrHeadersTooLarge
    if line == "\r\n" or line == "\n":
      break

    totalHeaderBytes += line.len
    if totalHeaderBytes > MaxTotalHeaderBytes or parsed.headers.len >= MaxHeaderCount:
      return rrHeadersTooLarge

    let colon = line.find(':')
    if colon <= 0:
      return rrBadRequest
    let rawKey = line[0 ..< colon]
    if not isValidHeaderName(rawKey):
      return rrBadRequest
    let v = line[colon + 1 .. ^1].strip()
    parsed.headers.add((rawKey, v))

    let kl = rawKey.toLowerAscii()
    if kl == "content-length":
      if not isAsciiDigits(v):
        return rrBadRequest
      var parsedLen = 0
      try:
        parsedLen = parseInt(v)
      except CatchableError:
        return rrPayloadTooLarge
      if parsedLen < 0:
        return rrBadRequest
      if hasContentLength and parsedLen != contentLength:
        return rrBadRequest
      hasContentLength = true
      contentLength = parsedLen
    elif kl == "transfer-encoding":
      hasTransferEncoding = true
      if "chunked" in v.toLowerAscii():
        isChunked = true
      else:
        return rrBadRequest
    elif kl == "connection" or kl == "proxy-connection":
      let vl = v.toLowerAscii()
      if "close" in vl:
        parsed.keepAlive = false
      elif "keep-alive" in vl:
        parsed.keepAlive = true

  # RFC 9112 §6.3: reject simultaneous Transfer-Encoding and Content-Length
  if hasTransferEncoding and hasContentLength:
    return rrBadRequest

  if parsed.httpMethod != "CONNECT":
    if isChunked:
      let status = readBoundedChunkedBody(sock, maxBodyBytes, timeoutMs, parsed.body)
      if status != rrOk:
        return status
    elif hasContentLength and contentLength > 0:
      let status = readBoundedExact(sock, contentLength, maxBodyBytes, timeoutMs, parsed.body)
      if status != rrOk:
        return status

  return rrOk

proc sendErrorResponse(sock: net.Socket, statusCode: int, message: string) =
  let reason = httpStatusReason(statusCode)
  let body = """{"error":""" & escapeJson(message) & ""","status":""" & $statusCode & "}\n"
  let resp = "HTTP/1.1 " & $statusCode & " " & reason & "\r\n" &
             "Content-Type: application/json; charset=utf-8\r\n" &
             "Content-Length: " & $body.len & "\r\n" &
             "Connection: close\r\n\r\n" & body
  discard sendString(sock, resp)

proc sendProxyAuthRequired(sock: net.Socket) =
  let body = """{"error":"Proxy Authentication Required","status":407}""" & "\n"
  let resp = "HTTP/1.1 407 Proxy Authentication Required\r\n" &
             "Proxy-Authenticate: Basic realm=\"nimper-proxy\"\r\n" &
             "Content-Type: application/json; charset=utf-8\r\n" &
             "Content-Length: " & $body.len & "\r\n" &
             "Connection: close\r\n\r\n" & body
  discard sendString(sock, resp)

proc sendReadError(sock: net.Socket, status: ReadReqStatus) =
  case status
  of rrBadRequest:
    sendErrorResponse(sock, 400, "Bad Request")
  of rrPayloadTooLarge:
    sendErrorResponse(sock, 413, "Payload Too Large")
  of rrHeadersTooLarge:
    sendErrorResponse(sock, 431, "Request Header Fields Too Large")
  of rrTimeout:
    sendErrorResponse(sock, 408, "Request Timeout")
  of rrOk, rrEof:
    discard

proc findHostHeader(headers: openArray[(string, string)]): string =
  for (k, v) in headers:
    if cmpIgnoreCase(k, "host") == 0:
      return v.strip()
  return ""

proc parsePortStrict(portStr: string): (int, bool) =
  if not isAsciiDigits(portStr) or portStr.len > 5:
    return (0, false)
  try:
    let p = parseInt(portStr)
    if p >= 1 and p <= 65535:
      return (p, true)
  except CatchableError:
    discard
  return (0, false)

proc parseConnectAuthority*(rawTarget: string): (string, int, bool) =
  ## Strictly parses `host:port` (including IPv6 `[::1]:443`) from a `CONNECT` request target.
  ## Returns `(host, port, ok)`. Rejects invalid hosts and ports outside `1..65535`.
  let clean = rawTarget.strip()
  if clean.len == 0:
    return ("", 0, false)

  if clean.startsWith("["):
    let closeBracket = clean.find(']')
    if closeBracket <= 1:
      return ("", 0, false)
    let host = clean[1 ..< closeBracket].toLowerAscii()
    if not certs.isIpAddress(host):
      return ("", 0, false)
    if closeBracket + 1 == clean.len:
      return (host, 443, true)
    if clean[closeBracket + 1] != ':':
      return ("", 0, false)
    let (port, ok) = parsePortStrict(clean[closeBracket + 2 .. ^1])
    if not ok:
      return ("", 0, false)
    return (host, port, true)

  let firstColon = clean.find(':')
  let lastColon = clean.rfind(':')
  if firstColon != lastColon:
    # Unbracketed IPv6 literal is invalid in host:port authority
    return ("", 0, false)

  if lastColon > 0:
    let host = clean[0 ..< lastColon].toLowerAscii()
    let (port, ok) = parsePortStrict(clean[lastColon + 1 .. ^1])
    if not ok or not isValidHostTarget(host):
      return ("", 0, false)
    return (host, port, true)

  let host = clean.toLowerAscii()
  if not isValidHostTarget(host):
    return ("", 0, false)
  return (host, 443, true)

proc formatAuthority*(host: string, port: int, defaultPort: int = 443): string =
  ## Formats a host and port as a valid RFC 3986 authority, re-wrapping IPv6 literals in `[...]`.
  let cleanHost = host.strip().toLowerAscii()
  let hostPart =
    if ':' in cleanHost and not cleanHost.startsWith("["):
      "[" & cleanHost & "]"
    else:
      cleanHost
  if port == defaultPort:
    return hostPart
  return hostPart & ":" & $port

proc isValidHostHeader*(hostHeader: string): bool =
  ## Validates a Host header (`host` or `host:port`, including bracketed IPv6).
  let clean = hostHeader.strip()
  if clean.len == 0:
    return false
  let (_, _, ok) = parseConnectAuthority(clean)
  return ok

proc normalizeAuthority*(authority: string, defaultPort: int): string =
  ## Normalizes an authority string (`host[:port]`) to lowercase with default port stripped.
  let clean = authority.strip()
  if clean.len == 0:
    return ""
  let (host, parsedPort, ok) = parseConnectAuthority(clean)
  if not ok:
    return ""
  # Note: parseConnectAuthority defaults portless authority to 443; detect whether an explicit port was given.
  var hasExplicitPort = false
  if clean.startsWith("["):
    let cb = clean.find(']')
    hasExplicitPort = cb > 0 and cb + 1 < clean.len and clean[cb + 1] == ':'
  else:
    hasExplicitPort = ':' in clean
  let effectivePort = if hasExplicitPort: parsedPort else: defaultPort
  return formatAuthority(host, effectivePort, defaultPort)

proc buildTargetUrl*(req: ParsedHttpRequest, defaultScheme: string, connectAuthority: string = ""): string =
  ## Resolves the full target URL for `nimper` from a plain HTTP forward-proxy request.
  let raw = req.rawTarget.strip()
  if raw.startsWith("http://") or raw.startsWith("https://"):
    return raw

  var host = findHostHeader(req.headers)
  if host.len > 0:
    if not isValidHostHeader(host):
      return ""
  else:
    host = connectAuthority

  if host.len == 0:
    return ""

  let defaultPort = if defaultScheme == "https": 443 else: 80
  let normalizedHost = normalizeAuthority(host, defaultPort)
  if normalizedHost.len == 0:
    return ""

  let pathPart = if raw.startsWith("/"): raw else: "/" & raw
  result = defaultScheme & "://" & normalizedHost & pathPart

proc buildMitmTargetUrl*(req: ParsedHttpRequest, connectAuthority: string): (string, int) =
  ## Strictly resolves the target URL inside an HTTPS `CONNECT` MITM tunnel.
  ## Enforces `https` scheme and verifies that any inner `Host` header or absolute-form
  ## request-target authority matches `connectAuthority`. Returns `(url, errStatus)`.
  let expectedAuth = normalizeAuthority(connectAuthority, 443)
  if expectedAuth.len == 0:
    return ("", 400)

  let raw = req.rawTarget.strip()
  var pathPart = raw

  if raw.startsWith("http://"):
    # Reject scheme downgrade inside an HTTPS CONNECT tunnel
    return ("", 421)
  elif raw.startsWith("https://"):
    let rest = raw[8 .. ^1]
    let slashIdx = rest.find('/')
    let queryIdx = rest.find('?')
    var authEnd = rest.len
    if slashIdx >= 0 and slashIdx < authEnd:
      authEnd = slashIdx
    if queryIdx >= 0 and queryIdx < authEnd:
      authEnd = queryIdx
    let reqAuth = rest[0 ..< authEnd]
    let normReqAuth = normalizeAuthority(reqAuth, 443)
    if normReqAuth.len == 0:
      return ("", 400)
    if normReqAuth != expectedAuth:
      return ("", 421)
    if authEnd < rest.len:
      pathPart = rest[authEnd .. ^1]
      if not pathPart.startsWith("/"):
        pathPart = "/" & pathPart
    else:
      pathPart = "/"
  else:
    if not pathPart.startsWith("/"):
      pathPart = "/" & pathPart

  let hostHdr = findHostHeader(req.headers)
  if hostHdr.len > 0:
    if not isValidHostHeader(hostHdr):
      return ("", 400)
    let normHost = normalizeAuthority(hostHdr, 443)
    if normHost != expectedAuth:
      return ("", 421)

  return ("https://" & expectedAuth & pathPart, 0)

proc upstreamHttpVersionString(ver: int): string =
  case ver
  of ord(HTTP_VERSION_1_0): "HTTP/1.0"
  of ord(HTTP_VERSION_1_1): "HTTP/1.1"
  of ord(HTTP_VERSION_2_0), ord(HTTP_VERSION_2TLS), ord(HTTP_VERSION_2_PRIOR_KNOWLEDGE): "HTTP/2"
  of ord(HTTP_VERSION_3), ord(HTTP_VERSION_3ONLY): "HTTP/3"
  else: "unknown"

proc forwardViaNimper*(
  sock: net.Socket,
  httpReq: ParsedHttpRequest,
  targetUrl: string,
  baseCfg: ProxyConfig,
  connectOverrides: RequestOverrides = RequestOverrides(),
  keepAlive: bool = false,
  session: ImpersonateSession = nil,
  shareHandle: PSH = nil
): bool =
  ## Streams `httpReq` against `targetUrl` using `nimper` directly to `sock` without buffering
  ## the full response body in memory. Returns `true` if the client connection can be kept alive.
  let mergedOverrides = extractOverridesFromHeaders(httpReq.headers, connectOverrides)
  let resolved = resolveRequestConfig(baseCfg, mergedOverrides)
  let forwardHeaders = filterUpstreamHeaders(httpReq.headers, resolved)
  let isRange = hasRangeHeader(httpReq.headers)
  let stallSec = max(10, resolved.timeoutMs div 1000)

  logInfo(
    baseCfg.verbose,
    httpReq.httpMethod & " " & targetUrl &
    " [target=" & resolved.target &
    ", range=" & $isRange &
    ", defaultHeaders=" & $resolved.defaultHeaders &
    ", followRedirects=" & $resolved.followRedirects & "]"
  )

  var nimperReq = initRequest(
    url = targetUrl,
    httpMethod = httpReq.httpMethod,
    target = resolved.target,
    defaultHeaders = resolved.defaultHeaders,
    headers = forwardHeaders,
    body = httpReq.body,
    timeoutMs = 0, # Use stall detection (lowSpeedLimit/lowSpeedTimeSec) instead of hard total duration timeout
    connectTimeoutMs = resolved.connectTimeoutMs,
    lowSpeedLimit = 1,
    lowSpeedTimeSec = stallSec,
    bufferSize = StreamBufferSize,
    httpContentDecoding = not isRange,
    followRedirects = resolved.followRedirects,
    safeRedirects = resolved.safeRedirects,
    maxRedirects = resolved.maxRedirects,
    verifySsl = resolved.verifySsl,
    proxy = resolved.upstreamProxy,
    httpVersion = resolved.httpVersion,
    share = shareHandle
  )
  if isRange:
    nimperReq.acceptEncoding = "identity"

  var headersSentToClient = false
  var useChunkedFraming = false
  var noBodyResponse = false

  let onHeadersCb = proc(head: StreamResponseHead): bool {.gcsafe.} =
    if isClientDisconnected(sock):
      return false

    let statusCode = if head.statusCode > 0: head.statusCode else: 200
    let reason = httpStatusReason(statusCode)
    noBodyResponse =
      (httpReq.httpMethod == "HEAD") or
      (statusCode in [101, 204, 304]) or
      (statusCode >= 100 and statusCode < 200)

    var upstreamContentLen = ""
    var upstreamContentEnc = ""
    var connectionNominated = initHashSet[string]()
    if head.headers != nil:
      for k, v in head.headers.pairs:
        let kl = k.toLowerAscii()
        let sv = sanitizeHeaderValue(v).strip()
        if kl == "content-length" and upstreamContentLen.len == 0:
          if isAsciiDigits(sv):
            upstreamContentLen = sv
        elif kl == "content-encoding" and upstreamContentEnc.len == 0:
          upstreamContentEnc = sv
        elif kl == "connection":
          for tok in sv.split(','):
            let cleanTok = tok.strip().toLowerAscii()
            if cleanTok.len > 0:
              connectionNominated.incl(cleanTok)

    let isDecodedOnTheFly =
      nimperReq.httpContentDecoding and
      upstreamContentEnc.len > 0 and
      cmpIgnoreCase(upstreamContentEnc, "identity") != 0

    if noBodyResponse:
      useChunkedFraming = false
    elif upstreamContentLen.len > 0 and not isDecodedOnTheFly:
      useChunkedFraming = false
    else:
      useChunkedFraming = true

    var headerBuf = newStringOfCap(512)
    headerBuf.add("HTTP/1.1 " & $statusCode & " " & reason & "\r\n")

    if head.headers != nil:
      for k, v in head.headers.pairs:
        if not isValidHeaderName(k):
          continue
        let kl = k.toLowerAscii()
        if kl in ["transfer-encoding", "content-length", "connection", "proxy-connection",
                  "keep-alive", "te", "trailer", "upgrade"]:
          continue
        if kl in connectionNominated:
          continue
        if kl == "content-encoding" and nimperReq.httpContentDecoding:
          continue
        headerBuf.add(k & ": " & sanitizeHeaderValue(v) & "\r\n")

    headerBuf.add("X-Nimper-Target: " & sanitizeHeaderValue(resolved.target) & "\r\n")
    if head.url.len > 0:
      headerBuf.add("X-Nimper-Effective-Url: " & sanitizeHeaderValue(head.url) & "\r\n")
    headerBuf.add("X-Nimper-Upstream-Protocol: " & upstreamHttpVersionString(head.httpVersion) & "\r\n")
    if head.redirectCount > 0:
      headerBuf.add("X-Nimper-Redirect-Count: " & $head.redirectCount & "\r\n")

    if noBodyResponse:
      if upstreamContentLen.len > 0 and not isDecodedOnTheFly:
        headerBuf.add("Content-Length: " & upstreamContentLen & "\r\n")
    elif useChunkedFraming:
      headerBuf.add("Transfer-Encoding: chunked\r\n")
    else:
      headerBuf.add("Content-Length: " & upstreamContentLen & "\r\n")

    headerBuf.add("Connection: " & (if keepAlive: "keep-alive" else: "close") & "\r\n")
    headerBuf.add("\r\n")

    if not sendString(sock, headerBuf):
      return false
    headersSentToClient = true
    return true

  let onChunkCb = proc(data: pointer, len: int): bool {.gcsafe.} =
    if noBodyResponse or len <= 0:
      return true
    if useChunkedFraming:
      let prefix = toHexLower(len) & "\r\n"
      if not sendString(sock, prefix):
        return false
      if not sendAll(sock, data, len):
        return false
      if not sendString(sock, "\r\n"):
        return false
      return true
    else:
      return sendAll(sock, data, len)

  let onProgressCb = proc(dlTotal, dlNow, ulTotal, ulNow: int64): bool {.gcsafe.} =
    return not isClientDisconnected(sock)

  var resp: Response
  try:
    # Always use stateless `performStreaming` attached to `globalShare` (with `shareCookies = false`)
    # so per-handle in-memory libcurl cookies can never leak across different proxy clients.
    discard session
    resp = performStreaming(nimperReq, onHeadersCb, onChunkCb, onProgressCb)
  except CurlImpersonateError as e:
    if not headersSentToClient:
      logError("nimper error for " & targetUrl & ": " & e.msg)
      sendErrorResponse(sock, 502, "Bad Gateway: upstream request failed")
    return false
  except CatchableError as e:
    if not headersSentToClient:
      logError("unexpected error for " & targetUrl & ": " & e.msg)
      sendErrorResponse(sock, 500, "Internal Proxy Error")
    return false

  if resp.abortedByCallback:
    logInfo(baseCfg.verbose, "Client disconnected mid-stream; aborted upstream download for " & targetUrl)
    return false

  if useChunkedFraming and headersSentToClient and not noBodyResponse:
    if not sendString(sock, "0\r\n\r\n"):
      return false

  return keepAlive

proc handleConnectMitm(
  client: net.Socket,
  connectReq: ParsedHttpRequest,
  cfg: ProxyConfig,
  shareHandle: PSH
) =
  let (host, port, ok) = parseConnectAuthority(connectReq.rawTarget)
  if not ok or host.len == 0 or not isValidHostTarget(host):
    sendErrorResponse(client, 400, "Invalid CONNECT authority")
    return

  let connectOverrides = extractOverridesFromHeaders(connectReq.headers)
  let authority = formatAuthority(host, port, defaultPort = 443)
  logInfo(cfg.verbose, "CONNECT " & authority & " (MITM TLS termination)")

  var certPair: CertPair
  try:
    certPair = getOrCreateHostCert(cfg.caDir, host)
  except CatchableError as e:
    logError("Failed to generate MITM certificate for " & host & ": " & e.msg)
    sendErrorResponse(client, 502, "Failed to establish TLS tunnel")
    return

  # Acknowledge the CONNECT tunnel
  if not sendString(client, "HTTP/1.1 200 Connection Established\r\nProxy-Agent: nimper-proxy\r\n\r\n"):
    return

  var sslCtx: SslContext = nil
  try:
    sslCtx = createServerSslContext(certPair)
    wrapConnectedSocket(sslCtx, client, handshakeAsServer, host)
  except CatchableError as e:
    logError("TLS handshake with client failed for " & host & ": " & e.msg)
    if sslCtx != nil:
      try: sslCtx.destroyContext() except CatchableError: discard
    return

  defer:
    if sslCtx != nil:
      try: sslCtx.destroyContext() except CatchableError: discard

  # Serve one or more decrypted HTTP/1.1 requests inside the TLS tunnel
  while true:
    var innerReq: ParsedHttpRequest
    let readStatus = readHttpRequest(client, innerReq, cfg.maxBodyBytes, cfg.clientReadTimeoutMs)
    if readStatus != rrOk:
      sendReadError(client, readStatus)
      break
    let (targetUrl, errStatus) = buildMitmTargetUrl(innerReq, authority)
    if errStatus != 0 or targetUrl.len == 0:
      if errStatus == 421:
        sendErrorResponse(client, 421, "Misdirected Request: tunneled authority does not match CONNECT target")
      else:
        sendErrorResponse(client, 400, "Invalid or missing Host header in tunneled request")
      break
    var canKeepAlive = false
    try:
      canKeepAlive = forwardViaNimper(
        client,
        innerReq,
        targetUrl,
        cfg,
        connectOverrides = connectOverrides,
        keepAlive = innerReq.keepAlive,
        shareHandle = shareHandle
      )
    except CatchableError:
      break
    if not canKeepAlive or not innerReq.keepAlive:
      break

proc handleClientSocket(
  client: net.Socket,
  cfg: ProxyConfig,
  shareHandle: PSH
) =
  while true:
    var req: ParsedHttpRequest
    let readStatus = readHttpRequest(client, req, cfg.maxBodyBytes, cfg.clientReadTimeoutMs)
    if readStatus != rrOk:
      sendReadError(client, readStatus)
      break

    if not checkProxyAuth(req.headers, cfg.authCredentials):
      sendProxyAuthRequired(client)
      break

    if req.httpMethod == "CONNECT":
      handleConnectMitm(client, req, cfg, shareHandle)
      break

    # Built-in proxy health/status endpoint when accessed directly
    if req.rawTarget == "/__nimper_proxy/status":
      let body = """{"status":"ok","defaultTarget":""" & escapeJson(cfg.target) & ""","impersonateBuild":""" & $isImpersonateBuild() & "}\n"
      let resp = "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: " & $body.len & "\r\nConnection: close\r\n\r\n" & body
      discard sendString(client, resp)
      break

    let targetUrl = buildTargetUrl(req, "http")
    if targetUrl.len == 0:
      sendErrorResponse(client, 400, "Missing target URL or Host header")
      break

    var canKeepAlive = false
    try:
      canKeepAlive = forwardViaNimper(
        client,
        req,
        targetUrl,
        cfg,
        keepAlive = req.keepAlive,
        shareHandle = shareHandle
      )
    except CatchableError:
      break

    if not canKeepAlive or not req.keepAlive:
      break

proc enqueueSocket(q: ptr SocketQueue, fd: SocketHandle) =
  acquire(q.lock)
  while q.count >= MaxSocketQueueCapacity:
    wait(q.notFull, q.lock)
  q.buf[q.tail] = fd
  q.tail = (q.tail + 1) mod MaxSocketQueueCapacity
  inc(q.count)
  signal(q.notEmpty)
  release(q.lock)

proc dequeueSocket(q: ptr SocketQueue): SocketHandle =
  acquire(q.lock)
  while q.count == 0:
    wait(q.notEmpty, q.lock)
  result = q.buf[q.head]
  q.head = (q.head + 1) mod MaxSocketQueueCapacity
  dec(q.count)
  signal(q.notFull)
  release(q.lock)

proc workerPoolProc(args: WorkerThreadArgs) {.thread.} =
  {.cast(gcsafe).}:
    while true:
      let fd = dequeueSocket(args.queue)
      if fd == osInvalidSocket:
        break
      let client = newSocket(fd, buffered = true)
      try:
        try:
          client.setSockOpt(OptNoDelay, true)
        except CatchableError:
          discard
        applyClientSocketTimeouts(client, args.cfg.clientReadTimeoutMs)
        handleClientSocket(client, args.cfg, args.shareHandle)
      except CatchableError as e:
        if args.cfg.verbose:
          logError("Worker exception: " & e.msg)
      finally:
        try:
          client.close()
        except CatchableError:
          discard

proc runProxyServer*(cfg: ProxyConfig) =
  ## Initializes `nimper`, the MITM Root CA, a cross-worker `CURLSH*` cache, and a bounded
  ## pre-allocated worker thread pool, then dispatches incoming proxy connections via a queue.
  validateProxyConfig(cfg)
  ensureGlobalInit()
  discard ensureRootCa(cfg.caDir)

  let globalShare = newImpersonateShare(
    shareDns = true,
    shareSslSession = true,
    shareConnect = true,
    shareCookies = false
  )
  defer:
    globalShare.close()

  var queuePtr = cast[ptr SocketQueue](allocShared0(sizeof(SocketQueue)))
  initLock(queuePtr.lock)
  initCond(queuePtr.notEmpty)
  initCond(queuePtr.notFull)

  let numWorkers = max(2, cfg.workerThreads)
  var workers = newSeq[Thread[WorkerThreadArgs]](numWorkers)
  for i in 0 ..< numWorkers:
    createThread(
      workers[i],
      workerPoolProc,
      WorkerThreadArgs(
        workerId: i,
        cfg: cfg,
        queue: queuePtr,
        shareHandle: globalShare.handle
      )
    )

  var server = newSocket()
  server.setSockOpt(OptReuseAddr, true)
  server.bindAddr(Port(cfg.port), cfg.bindAddr)
  server.listen()
  let serverFd = server.getFd()

  logInfo(
    cfg.verbose,
    "Listening on " & cfg.bindAddr & ":" & $cfg.port &
    " with " & $numWorkers & " pooled worker threads"
  )

  while true:
    var clientFd = osInvalidSocket
    try:
      let (fd, _) = nativesockets.accept(serverFd)
      clientFd = fd
    except CatchableError:
      continue

    if clientFd == osInvalidSocket:
      continue

    enqueueSocket(queuePtr, clientFd)
