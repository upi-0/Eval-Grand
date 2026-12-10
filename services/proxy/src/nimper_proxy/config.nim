#
#          nimper-proxy — Configuration & Per-Request Header Overrides
#

import std/[os, strutils, net]
import nimper

const
  MinRequestTimeoutMs* = 1_000
  MaxRequestTimeoutMs* = 120_000
  DefaultMaxBodyBytes* = 16 * 1024 * 1024 # 16 MiB
  DefaultClientReadTimeoutMs* = 30_000

type
  ProxyConfig* = object
    bindAddr*: string
    port*: int
    workerThreads*: int
    target*: string
    defaultHeaders*: bool
    followRedirects*: bool
    safeRedirects*: bool
    maxRedirects*: int
    verifySsl*: bool
    upstreamProxy*: string
    timeoutMs*: int
    connectTimeoutMs*: int
    caDir*: string
    authCredentials*: string
    allowUnauthenticated*: bool
    allowUnsafeHeaders*: bool
    maxBodyBytes*: int
    clientReadTimeoutMs*: int
    verbose*: bool
    listTargets*: bool
    showHelp*: bool

  RequestOverrides* = object
    hasTarget*: bool
    target*: string
    hasDefaultHeaders*: bool
    defaultHeaders*: bool
    hasFollowRedirects*: bool
    followRedirects*: bool
    hasSafeRedirects*: bool
    safeRedirects*: bool
    hasVerifySsl*: bool
    verifySsl*: bool
    hasUpstreamProxy*: bool
    upstreamProxy*: string
    hasTimeoutMs*: bool
    timeoutMs*: int
    hasHttpVersion*: bool
    httpVersion*: abi.HTTP_VERSION
    preserveUserAgent*: bool

  ResolvedRequestConfig* = object
    target*: string
    defaultHeaders*: bool
    followRedirects*: bool
    safeRedirects*: bool
    maxRedirects*: int
    verifySsl*: bool
    upstreamProxy*: string
    timeoutMs*: int
    connectTimeoutMs*: int
    httpVersion*: abi.HTTP_VERSION
    preserveUserAgent*: bool

proc parseBoolFlag*(val: string, defaultVal: bool = false): bool =
  let clean = val.strip().toLowerAscii()
  case clean
  of "1", "true", "yes", "on", "y":
    return true
  of "0", "false", "no", "off", "n":
    return false
  else:
    return defaultVal

proc parseHttpVersionHeader*(val: string): abi.HTTP_VERSION =
  let clean = val.strip().toLowerAscii()
  case clean
  of "1.0", "http/1.0":
    return HTTP_VERSION_1_0
  of "1.1", "http/1.1", "1":
    return HTTP_VERSION_1_1
  of "2", "2.0", "h2", "http/2":
    return HTTP_VERSION_2_0
  of "2tls", "h2tls":
    return HTTP_VERSION_2TLS
  of "3", "3.0", "h3", "http/3":
    return HTTP_VERSION_3
  of "3only", "h3only":
    return HTTP_VERSION_3ONLY
  else:
    return HTTP_VERSION_NONE

proc clampTimeoutMs*(ms: int): int =
  if ms < MinRequestTimeoutMs:
    return MinRequestTimeoutMs
  if ms > MaxRequestTimeoutMs:
    return MaxRequestTimeoutMs
  return ms

proc isLoopbackBindAddr*(bindAddr: string): bool =
  var clean = bindAddr.strip().toLowerAscii()
  if clean.startsWith("[") and clean.endsWith("]") and clean.len >= 2:
    clean = clean[1 .. ^2]
  if clean == "localhost" or clean == "::1":
    return true
  try:
    let ip = parseIpAddress(clean)
    case ip.family
    of IpAddressFamily.IPv4:
      return ip.address_v4[0] == 127'u8
    of IpAddressFamily.IPv6:
      for i in 0 ..< 15:
        if ip.address_v6[i] != 0'u8:
          return false
      return ip.address_v6[15] == 1'u8
  except CatchableError:
    return false

proc validateProxyConfig*(cfg: ProxyConfig) =
  ## Validates operator configuration and raises `ValueError` on unsafe or invalid settings.
  if cfg.port < 1 or cfg.port > 65535:
    raise newException(ValueError, "Port must be between 1 and 65535, got: " & $cfg.port)
  if cfg.workerThreads < 2:
    raise newException(ValueError, "Worker thread count must be >= 2, got: " & $cfg.workerThreads)
  if cfg.maxBodyBytes < 0:
    raise newException(ValueError, "Max body bytes must be >= 0, got: " & $cfg.maxBodyBytes)
  if cfg.clientReadTimeoutMs < 1_000:
    raise newException(ValueError, "Client read timeout must be >= 1000 ms, got: " & $cfg.clientReadTimeoutMs)
  if cfg.authCredentials.len > 0 and ':' notin cfg.authCredentials:
    raise newException(ValueError, "Proxy auth credentials must be in 'username:password' format")
  if not isLoopbackBindAddr(cfg.bindAddr) and cfg.authCredentials.len == 0 and not cfg.allowUnauthenticated:
    raise newException(
      ValueError,
      "Refusing to bind to non-loopback address '" & cfg.bindAddr &
      "' without proxy authentication. Set --auth / NIMPER_AUTH or explicitly pass --allow-unauthenticated."
    )

proc parseCliInt(flagName, val: string): int =
  try:
    result = parseInt(val)
  except ValueError:
    raise newException(ValueError, "Invalid integer value for " & flagName & ": '" & val & "'")

proc initDefaultProxyConfig*(): ProxyConfig =
  result.bindAddr = getEnv("NIMPER_BIND", "127.0.0.1")
  try:
    result.port = parseInt(getEnv("NIMPER_PORT", "8080"))
  except ValueError:
    result.port = 8080
  try:
    result.workerThreads = max(2, parseInt(getEnv("NIMPER_WORKERS", "32")))
  except ValueError:
    result.workerThreads = 32
  result.target = getEnv("NIMPER_TARGET", $itFirefox155)
  result.defaultHeaders = parseBoolFlag(getEnv("NIMPER_DEFAULT_HEADERS", "true"), true)
  result.followRedirects = parseBoolFlag(getEnv("NIMPER_FOLLOW_REDIRECTS", "false"), false)
  result.safeRedirects = parseBoolFlag(getEnv("NIMPER_SAFE_REDIRECTS", "false"), false)
  result.maxRedirects = 30
  result.verifySsl = parseBoolFlag(getEnv("NIMPER_VERIFY_SSL", "true"), true)
  result.upstreamProxy = getEnv("NIMPER_UPSTREAM_PROXY", "")
  try:
    result.timeoutMs = clampTimeoutMs(parseInt(getEnv("NIMPER_TIMEOUT_MS", "30000")))
  except ValueError:
    result.timeoutMs = 30_000
  try:
    result.connectTimeoutMs = max(1_000, parseInt(getEnv("NIMPER_CONNECT_TIMEOUT_MS", "10000")))
  except ValueError:
    result.connectTimeoutMs = 10_000
  result.caDir = getEnv("NIMPER_CA_DIR", getHomeDir() / ".cache" / "nimper-proxy" / "certs")
  result.authCredentials = getEnv("NIMPER_AUTH", "")
  result.allowUnauthenticated = parseBoolFlag(getEnv("NIMPER_ALLOW_UNAUTHENTICATED", "false"), false)
  result.allowUnsafeHeaders = parseBoolFlag(getEnv("NIMPER_ALLOW_UNSAFE_HEADERS", "false"), false)
  try:
    result.maxBodyBytes = max(0, parseInt(getEnv("NIMPER_MAX_BODY_BYTES", $DefaultMaxBodyBytes)))
  except ValueError:
    result.maxBodyBytes = DefaultMaxBodyBytes
  try:
    result.clientReadTimeoutMs = max(1_000, parseInt(getEnv("NIMPER_CLIENT_TIMEOUT_MS", $DefaultClientReadTimeoutMs)))
  except ValueError:
    result.clientReadTimeoutMs = DefaultClientReadTimeoutMs
  result.verbose = parseBoolFlag(getEnv("NIMPER_VERBOSE", "false"), false)

proc parseCliConfig*(args: seq[string] = commandLineParams()): ProxyConfig =
  result = initDefaultProxyConfig()
  var i = 0
  while i < args.len:
    let arg = args[i]
    inc i
    if not arg.startsWith("-") or arg == "-" or arg == "--":
      continue
    let stripped = if arg.startsWith("--"): arg[2 .. ^1] else: arg[1 .. ^1]
    var rawKey = stripped
    var inlineVal = ""
    var hasInlineVal = false
    for sepIdx in 0 ..< stripped.len:
      if stripped[sepIdx] in {'=', ':'}:
        rawKey = stripped[0 ..< sepIdx]
        inlineVal = stripped[sepIdx + 1 .. ^1]
        hasInlineVal = true
        break
    let key = rawKey.toLowerAscii().replace("_", "-")
    template consumeVal(): string =
      if hasInlineVal:
        inlineVal
      elif i < args.len:
        let v = args[i]
        inc i
        v
      else:
        ""

    case key
    of "b", "bind", "host":
      result.bindAddr = consumeVal()
    of "p", "port":
      let v = consumeVal()
      if v.len > 0:
        result.port = parseCliInt("--port", v)
    of "w", "workers", "threads":
      let v = consumeVal()
      if v.len > 0:
        result.workerThreads = max(2, parseCliInt("--workers", v))
    of "t", "target", "impersonate":
      result.target = consumeVal()
    of "default-headers":
      if hasInlineVal:
        result.defaultHeaders = parseBoolFlag(inlineVal, true)
      elif i < args.len and not args[i].startsWith("-"):
        result.defaultHeaders = parseBoolFlag(args[i], true)
        inc i
      else:
        result.defaultHeaders = true
    of "no-default-headers":
      result.defaultHeaders = false
    of "follow-redirects", "location", "l":
      if hasInlineVal:
        result.followRedirects = parseBoolFlag(inlineVal, true)
      else:
        result.followRedirects = true
    of "safe-redirects":
      if hasInlineVal:
        result.safeRedirects = parseBoolFlag(inlineVal, true)
      else:
        result.safeRedirects = true
    of "max-redirects":
      let v = consumeVal()
      if v.len > 0:
        result.maxRedirects = max(0, parseCliInt("--max-redirects", v))
    of "verify-ssl":
      if hasInlineVal:
        result.verifySsl = parseBoolFlag(inlineVal, true)
      elif i < args.len and not args[i].startsWith("-"):
        result.verifySsl = parseBoolFlag(args[i], true)
        inc i
      else:
        result.verifySsl = true
    of "k", "insecure", "no-verify-ssl":
      result.verifySsl = false
    of "x", "upstream-proxy", "proxy":
      result.upstreamProxy = consumeVal()
    of "timeout", "timeout-ms":
      let v = consumeVal()
      if v.len > 0:
        result.timeoutMs = clampTimeoutMs(parseCliInt("--timeout", v))
    of "connect-timeout", "connect-timeout-ms":
      let v = consumeVal()
      if v.len > 0:
        result.connectTimeoutMs = max(1_000, parseCliInt("--connect-timeout", v))
    of "ca-dir":
      result.caDir = consumeVal()
    of "auth", "proxy-auth":
      result.authCredentials = consumeVal()
    of "allow-unauthenticated":
      if hasInlineVal:
        result.allowUnauthenticated = parseBoolFlag(inlineVal, true)
      else:
        result.allowUnauthenticated = true
    of "allow-unsafe-headers":
      if hasInlineVal:
        result.allowUnsafeHeaders = parseBoolFlag(inlineVal, true)
      else:
        result.allowUnsafeHeaders = true
    of "max-body-bytes":
      let v = consumeVal()
      if v.len > 0:
        result.maxBodyBytes = max(0, parseCliInt("--max-body-bytes", v))
    of "client-timeout-ms":
      let v = consumeVal()
      if v.len > 0:
        result.clientReadTimeoutMs = max(1_000, parseCliInt("--client-timeout-ms", v))
    of "v", "verbose":
      if hasInlineVal:
        result.verbose = parseBoolFlag(inlineVal, true)
      else:
        result.verbose = true
    of "list-targets":
      result.listTargets = true
    of "h", "help":
      result.showHelp = true
    else:
      discard

proc isHopByHopOrControlHeader*(keyLower: string): bool =
  ## Returns true if the header is a hop-by-hop proxy header or a `nimper-proxy` control header.
  case keyLower
  of "proxy-connection", "connection", "keep-alive", "transfer-encoding",
     "te", "trailer", "upgrade", "proxy-authenticate", "proxy-authorization",
     "x-impersonate", "x-nimper-target",
     "x-default-headers", "x-nimper-default-headers",
     "x-proxy", "x-nimper-proxy",
     "x-follow-redirects", "x-nimper-follow-redirects",
     "x-safe-redirects", "x-nimper-safe-redirects",
     "x-verify-ssl", "x-nimper-verify-ssl",
     "x-timeout-ms", "x-nimper-timeout-ms",
     "x-http-version", "x-nimper-http-version",
     "x-preserve-user-agent", "x-nimper-preserve-user-agent":
    return true
  else:
    return false

proc extractOverridesFromHeaders*(
  rawHeaders: openArray[(string, string)],
  existing: RequestOverrides = RequestOverrides()
): RequestOverrides =
  ## Inspects request headers for `X-Impersonate*` / `X-Nimper-*` overrides and merges them on top of `existing`.
  result = existing
  for (k, v) in rawHeaders:
    let kl = k.strip().toLowerAscii()
    let val = v.strip()
    case kl
    of "x-impersonate", "x-nimper-target":
      if val.len > 0:
        result.hasTarget = true
        result.target = val
    of "x-default-headers", "x-nimper-default-headers":
      result.hasDefaultHeaders = true
      result.defaultHeaders = parseBoolFlag(val, true)
    of "x-follow-redirects", "x-nimper-follow-redirects":
      result.hasFollowRedirects = true
      result.followRedirects = parseBoolFlag(val, false)
    of "x-safe-redirects", "x-nimper-safe-redirects":
      result.hasSafeRedirects = true
      result.safeRedirects = parseBoolFlag(val, false)
    of "x-verify-ssl", "x-nimper-verify-ssl":
      result.hasVerifySsl = true
      result.verifySsl = parseBoolFlag(val, true)
    of "x-proxy", "x-nimper-proxy":
      result.hasUpstreamProxy = true
      result.upstreamProxy = val
    of "x-timeout-ms", "x-nimper-timeout-ms":
      try:
        result.timeoutMs = parseInt(val)
        result.hasTimeoutMs = true
      except ValueError:
        discard
    of "x-http-version", "x-nimper-http-version":
      let hv = parseHttpVersionHeader(val)
      if hv != HTTP_VERSION_NONE:
        result.hasHttpVersion = true
        result.httpVersion = hv
    of "x-preserve-user-agent", "x-nimper-preserve-user-agent":
      result.preserveUserAgent = parseBoolFlag(val, false)
    else:
      discard

proc resolveRequestConfig*(base: ProxyConfig, ov: RequestOverrides): ResolvedRequestConfig =
  result.target = if ov.hasTarget: ov.target else: base.target
  result.defaultHeaders = if ov.hasDefaultHeaders: ov.defaultHeaders else: base.defaultHeaders
  result.maxRedirects = base.maxRedirects
  result.connectTimeoutMs = base.connectTimeoutMs
  result.httpVersion = if ov.hasHttpVersion: ov.httpVersion else: HTTP_VERSION_NONE
  result.preserveUserAgent = ov.preserveUserAgent

  # Security-sensitive header overrides are disabled by default unless explicitly opted in.
  # Even when enabled, per-request headers can never weaken operator-enabled `safeRedirects` or `verifySsl`.
  if base.allowUnsafeHeaders:
    result.followRedirects = if ov.hasFollowRedirects: ov.followRedirects else: base.followRedirects
    result.safeRedirects = base.safeRedirects or (ov.hasSafeRedirects and ov.safeRedirects)
    result.verifySsl = base.verifySsl or (ov.hasVerifySsl and ov.verifySsl)
    result.upstreamProxy = if ov.hasUpstreamProxy: ov.upstreamProxy else: base.upstreamProxy
  else:
    result.followRedirects = base.followRedirects
    result.safeRedirects = base.safeRedirects
    result.verifySsl = base.verifySsl
    result.upstreamProxy = base.upstreamProxy

  let rawTimeout = if ov.hasTimeoutMs: ov.timeoutMs else: base.timeoutMs
  result.timeoutMs = clampTimeoutMs(rawTimeout)

proc hasRangeHeader*(rawHeaders: openArray[(string, string)]): bool =
  ## Returns true if the request headers include an HTTP `Range` header.
  for (k, v) in rawHeaders:
    if cmpIgnoreCase(k.strip(), "range") == 0 and v.strip().len > 0:
      return true
  return false

proc filterUpstreamHeaders*(
  rawHeaders: openArray[(string, string)],
  resolved: ResolvedRequestConfig
): seq[(string, string)] =
  ## Filters client headers before passing them to `nimper`:
  ## - Strips hop-by-hop and `X-Impersonate*`/`X-Nimper-*` control headers
  ## - Strips `Host` (since `libcurl` generates `Host` / `:authority` from the URL)
  ## - Strips `Accept-Encoding` for normal requests (since `nimper` advertises and auto-decompresses `gzip, deflate, br, zstd`),
  ##   or forces `Accept-Encoding: identity` when a `Range` header is present to prevent userspace decompression
  ##   and preserve exact byte-offset alignment for streaming media clients (e.g. MPV / FFmpeg).
  ## - Strips `User-Agent` when `defaultHeaders = true` and `preserveUserAgent = false` so that
  ##   `libcurl-impersonate`'s authentic browser `User-Agent` is sent instead of `curl/8.x`
  result = @[]
  let isRange = hasRangeHeader(rawHeaders)
  for (k, v) in rawHeaders:
    let kl = k.strip().toLowerAscii()
    if isHopByHopOrControlHeader(kl):
      continue
    if kl == "host" or kl == "accept-encoding" or kl == "content-length":
      continue
    if kl == "user-agent" and resolved.defaultHeaders and not resolved.preserveUserAgent:
      continue
    result.add((k.strip(), v.strip()))
  if isRange:
    result.add(("Accept-Encoding", "identity"))

proc formatHelpText*(): string =
  result = """
nimper-proxy — HTTP & HTTPS (MITM CONNECT) Forward Proxy powered by nimper (libcurl-impersonate)

Usage:
  nimper_proxy [options]

Options:
  -b, --bind <addr>            Bind address (default: 127.0.0.1, env: NIMPER_BIND)
  -p, --port <port>            Listen port (default: 8080, env: NIMPER_PORT)
  -w, --workers <count>        Worker thread pool size (default: 32, env: NIMPER_WORKERS)
  -t, --target <profile>       Default browser target (default: firefox155, env: NIMPER_TARGET)
      --default-headers <bool> Inject default browser headers (default: true)
      --no-default-headers     Disable default browser headers
  -l, --follow-redirects       Follow upstream 3xx redirects automatically inside nimper
      --safe-redirects         Block redirects to private/loopback IPs (CURLFOLLOW_SAFE)
  -k, --insecure               Disable upstream SSL certificate verification
  -x, --upstream-proxy <url>   Chain requests through an upstream HTTP/SOCKS5 proxy
      --timeout <ms>           Request timeout in ms (default: 30000)
      --connect-timeout <ms>   Connect timeout in ms (default: 10000)
      --ca-dir <dir>           MITM Root CA & leaf cert cache directory
      --auth <user:pass>       Require Basic Proxy-Authorization (env: NIMPER_AUTH)
      --allow-unauthenticated  Allow non-loopback bind without --auth (env: NIMPER_ALLOW_UNAUTHENTICATED)
      --allow-unsafe-headers   Allow X-Follow-Redirects/X-Safe-Redirects/X-Verify-Ssl/X-Proxy overrides
      --max-body-bytes <n>     Max client request body bytes (default: 16777216, env: NIMPER_MAX_BODY_BYTES)
      --client-timeout-ms <ms> Client socket read/handshake timeout (default: 30000, env: NIMPER_CLIENT_TIMEOUT_MS)
      --list-targets           List all supported browser impersonation targets and exit
  -v, --verbose                Enable verbose request/response logging
  -h, --help                   Show this help message

Per-Request Header Overrides (sent as request or --proxy-header):
  X-Impersonate: <target>      Override browser target (e.g., firefox155, safari270, chrome152_macos, tor145)
  X-Default-Headers: <bool>    Toggle default browser headers (true/false)
  X-Follow-Redirects: <bool>   Toggle redirect following (requires --allow-unsafe-headers)
  X-Safe-Redirects: <bool>     Enable SSRF-safe redirects (requires --allow-unsafe-headers; cannot weaken)
  X-Verify-Ssl: <bool>         Enable upstream SSL verification (requires --allow-unsafe-headers; cannot weaken)
  X-Proxy: <url>               Per-request upstream proxy (requires --allow-unsafe-headers)
  X-Timeout-Ms: <ms>           Per-request timeout in ms (clamped to 1000..120000)
  X-Http-Version: <ver>        Force HTTP version (1.1, 2, 3, 3only)
  X-Preserve-User-Agent: true  Keep the client's User-Agent instead of browser default
"""

proc formatTargetsTable*(): string =
  result = "Supported Browser Impersonation Targets (nimper / libcurl-impersonate):\n"
  result.add(alignLeft("Target", 22) & alignLeft("Alias", 18) & alignLeft("Family", 10) &
             alignLeft("Version", 10) & alignLeft("HTTP/3 FP", 11) & "OS\n")
  result.add(repeat('-', 85) & "\n")
  for t in ImpersonateTarget:
    if t == itNone:
      continue
    let ti = t.info()
    let h3 = if ti.supportsHttp3Fingerprint: "yes" else: "no"
    result.add(
      alignLeft(ti.name, 22) &
      alignLeft(ti.alias, 18) &
      alignLeft($ti.family, 10) &
      alignLeft(ti.version, 10) &
      alignLeft(h3, 11) &
      ti.os & "\n"
    )
  result.add("\nShort family aliases: chrome, chrome_macos, chrome_android, firefox (ff), safari, safari_ios, edge, tor\n")
