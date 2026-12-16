#
#          nimper-proxy — MITM Certificate Authority & Leaf Certificate Manager
#

import std/[os, strutils, locks, net, openssl, times, algorithm, tables]
when not defined(windows):
  import std/posix

type
  CertError* = object of CatchableError

  CertPair* = object
    certPath*: string
    keyPath*: string

  BIGNUM = SslPtr
  PRSA = SslPtr
  PASN1_INTEGER = SslPtr
  PASN1_TIME = SslPtr
  PX509_EXTENSION = SslPtr
  PCONF = SslPtr

  X509V3_CTX {.pure.} = object
    flags: cint
    issuer_cert: PX509
    subject_cert: PX509
    subject_req: SslPtr
    crl: SslPtr
    db_meth: pointer
    db: pointer
    issuer_pkey: EVP_PKEY
    reserved: array[4, pointer] # Extra zeroed padding for ABI safety across OpenSSL versions

const
  RSA_F4 = 0x10001.culong
  MBSTRING_ASC = 0x1001.cint
  SECONDS_PER_DAY = 86400.clong
  MaxCachedHostCerts* = 512

{.pragma: lcrypto, cdecl, dynlib: DLLUtilName, importc.}
{.pragma: lssl, cdecl, dynlib: DLLSSLName, importc.}

proc SSL_CTX_up_ref(ctx: SslCtx): cint {.lssl.}

proc BN_new(): BIGNUM {.lcrypto.}
proc BN_free(a: BIGNUM) {.lcrypto.}
proc BN_set_word(a: BIGNUM, w: culong): cint {.lcrypto.}
proc BN_bin2bn(s: ptr uint8, len: cint, ret: BIGNUM): BIGNUM {.lcrypto.}
proc BN_to_ASN1_INTEGER(bn: BIGNUM, ai: PASN1_INTEGER): PASN1_INTEGER {.lcrypto.}

proc RSA_new(): PRSA {.lcrypto.}
proc RSA_free(r: PRSA) {.lcrypto.}
proc RSA_generate_key_ex(rsa: PRSA, bits: cint, e: BIGNUM, cb: pointer): cint {.lcrypto.}

proc EVP_PKEY_new(): EVP_PKEY {.lcrypto.}
proc EVP_PKEY_free(pkey: EVP_PKEY) {.lcrypto.}
proc EVP_PKEY_assign(pkey: EVP_PKEY, kind: cint, key: pointer): cint {.lcrypto.}
proc EVP_sha256(): EVP_MD {.lcrypto.}
proc SHA256(d: ptr uint8, n: csize_t, md: ptr uint8): ptr uint8 {.lcrypto.}

proc RAND_bytes(buf: ptr uint8, num: cint): cint {.lcrypto.}
proc BIO_new(t: PBIO_METHOD): BIO {.lcrypto.}
proc BIO_s_mem(): PBIO_METHOD {.lcrypto.}

proc PEM_write_bio_PrivateKey(bp: BIO, x: EVP_PKEY, enc: pointer, kstr: pointer,
                              klen: cint, cb: pointer, u: pointer): cint {.lcrypto.}
proc PEM_write_bio_X509(bp: BIO, x: PX509): cint {.lcrypto.}
proc PEM_read_bio_PrivateKey(bp: BIO, x: ptr EVP_PKEY, cb: pointer, u: pointer): EVP_PKEY {.lcrypto.}
proc PEM_read_bio_X509(bp: BIO, x: ptr PX509, cb: pointer, u: pointer): PX509 {.lcrypto.}

proc X509_new(): PX509 {.lcrypto.}
proc X509_free(a: PX509) {.lcrypto.}
proc X509_set_version(x: PX509, version: clong): cint {.lcrypto.}
proc X509_get_serialNumber(x: PX509): PASN1_INTEGER {.lcrypto.}
proc X509_getm_notBefore(x: PX509): PASN1_TIME {.lcrypto.}
proc X509_getm_notAfter(x: PX509): PASN1_TIME {.lcrypto.}
proc X509_gmtime_adj(s: PASN1_TIME, adj: clong): PASN1_TIME {.lcrypto.}
proc X509_cmp_current_time(s: PASN1_TIME): cint {.lcrypto.}
proc X509_get_subject_name(a: PX509): PX509_NAME {.lcrypto.}
proc X509_set_issuer_name(x: PX509, name: PX509_NAME): cint {.lcrypto.}
proc X509_set_pubkey(x: PX509, pkey: EVP_PKEY): cint {.lcrypto.}
proc X509_get_pubkey(x: PX509): EVP_PKEY {.lcrypto.}
proc X509_sign(x: PX509, pkey: EVP_PKEY, md: EVP_MD): cint {.lcrypto.}
proc X509_verify(a: PX509, r: EVP_PKEY): cint {.lcrypto.}

proc X509_NAME_add_entry_by_txt(name: PX509_NAME, field: cstring, kind: cint,
                                bytes: cstring, len: cint, loc: cint, set: cint): cint {.lcrypto.}

proc OBJ_txt2nid(s: cstring): cint {.lcrypto.}
proc X509V3_set_ctx(ctx: ptr X509V3_CTX, issuer: PX509, subject: PX509,
                    req: SslPtr, crl: SslPtr, flags: cint) {.lcrypto.}
proc X509V3_EXT_nconf_nid(conf: PCONF, ctx: ptr X509V3_CTX, ext_nid: cint,
                          value: cstring): PX509_EXTENSION {.lcrypto.}
proc X509_add_ext(x: PX509, ex: PX509_EXTENSION, loc: cint): cint {.lcrypto.}
proc X509_EXTENSION_free(a: PX509_EXTENSION) {.lcrypto.}

type
  CachedCaState = object
    caCert: PX509
    caPkey: EVP_PKEY
    leafPkey: EVP_PKEY
    caGen: uint64

  CachedHostCert = object
    pair: CertPair
    notAfterUnix: int64
    caGen: uint64
    lastTick: uint64
    rawSslCtx: SslCtx

var certLock: Lock
initLock(certLock)

var caCache = initTable[string, CachedCaState]()
var hostCertCache = initTable[string, CachedHostCert]()
var globalCaGen: uint64 = 1
var lruClock: uint64 = 0

proc makeHostCacheKey(caDir, cleanHost: string): string {.inline.} =
  result = newStringOfCap(caDir.len + 1 + cleanHost.len)
  result.add(caDir)
  result.add('\0')
  result.add(cleanHost)

proc freeCaState(st: var CachedCaState) =
  if not st.caCert.isNil:
    X509_free(st.caCert)
    st.caCert = nil
  if not st.caPkey.isNil:
    EVP_PKEY_free(st.caPkey)
    st.caPkey = nil
  if not st.leafPkey.isNil:
    EVP_PKEY_free(st.leafPkey)
    st.leafPkey = nil

proc invalidateCaDirCacheLocked(caDir: string) =
  ## Clears all in-memory CA and host leaf cert / SSL_CTX cache entries for `caDir`.
  ## Caller must hold `certLock`.
  {.cast(gcsafe).}:
    if caDir in caCache:
      var st = caCache[caDir]
      freeCaState(st)
      caCache.del(caDir)
    let prefix = caDir & "\0"
    var toDelete: seq[string] = @[]
    for k in hostCertCache.keys:
      if k.startsWith(prefix):
        toDelete.add(k)
    for k in toDelete:
      let entry = hostCertCache[k]
      if not entry.rawSslCtx.isNil:
        SslCtxFree(entry.rawSslCtx)
      hostCertCache.del(k)

proc evictMemoryHostCacheLocked(caDir: string, maxEntries: int) =
  ## Evicts the least-recently-used in-memory host cert entries for `caDir` when full.
  ## Caller must hold `certLock`.
  if maxEntries <= 0:
    return
  {.cast(gcsafe).}:
    let prefix = caDir & "\0"
    var count = 0
    var oldestKey = ""
    var oldestTick = high(uint64)
    for k, v in hostCertCache.pairs:
      if k.startsWith(prefix):
        inc count
        if v.lastTick < oldestTick:
          oldestTick = v.lastTick
          oldestKey = k
    if count >= maxEntries and oldestKey.len > 0:
      let entry = hostCertCache[oldestKey]
      if not entry.rawSslCtx.isNil:
        SslCtxFree(entry.rawSslCtx)
      hostCertCache.del(oldestKey)

proc openSslErrorMsg(context: string): string =
  var errs: seq[string] = @[]
  var buf = newString(256)
  while true:
    let code = ERR_get_error()
    if code == 0:
      break
    discard ERR_error_string(code, buf.cstring)
    let endIdx = buf.find('\0')
    let msg = if endIdx >= 0: buf[0 ..< endIdx] else: buf
    errs.add(msg)
  if errs.len > 0:
    result = context & ": " & errs.join("; ")
  else:
    result = context

proc raiseCertError(context: string) {.noreturn.} =
  raise newException(CertError, openSslErrorMsg(context))

proc bioToString(bio: BIO): string =
  result = ""
  var chunk = newString(4096)
  while true:
    let n = BIO_read(bio, chunk.cstring, chunk.len.cint)
    if n <= 0:
      break
    result.add(chunk[0 ..< n])

proc generateRsaKey(bits: cint = 2048): EVP_PKEY =
  let bn = BN_new()
  if bn.isNil:
    raiseCertError("BN_new failed")
  defer: BN_free(bn)

  if BN_set_word(bn, RSA_F4) != 1:
    raiseCertError("BN_set_word failed")

  let rsa = RSA_new()
  if rsa.isNil:
    raiseCertError("RSA_new failed")

  if RSA_generate_key_ex(rsa, bits, bn, nil) != 1:
    RSA_free(rsa)
    raiseCertError("RSA_generate_key_ex failed")

  let pkey = EVP_PKEY_new()
  if pkey.isNil:
    RSA_free(rsa)
    raiseCertError("EVP_PKEY_new failed")

  if EVP_PKEY_assign(pkey, EVP_PKEY_RSA, rsa) != 1:
    RSA_free(rsa)
    EVP_PKEY_free(pkey)
    raiseCertError("EVP_PKEY_assign failed")

  result = pkey

proc pkeyToPem(pkey: EVP_PKEY): string =
  let bio = BIO_new(BIO_s_mem())
  if bio.isNil:
    raiseCertError("BIO_new failed")
  defer: discard BIO_free(bio)

  if PEM_write_bio_PrivateKey(bio, pkey, nil, nil, 0, nil, nil) != 1:
    raiseCertError("PEM_write_bio_PrivateKey failed")
  result = bioToString(bio)

proc x509ToPem(cert: PX509): string =
  let bio = BIO_new(BIO_s_mem())
  if bio.isNil:
    raiseCertError("BIO_new failed")
  defer: discard BIO_free(bio)

  if PEM_write_bio_X509(bio, cert) != 1:
    raiseCertError("PEM_write_bio_X509 failed")
  result = bioToString(bio)

proc loadPrivateKey(path: string): EVP_PKEY =
  let data = readFile(path)
  if data.len == 0:
    raise newException(CertError, "Empty private key file: " & path)
  let bio = BIO_new_mem_buf(data.cstring, data.len.cint)
  if bio.isNil:
    raiseCertError("BIO_new_mem_buf failed")
  defer: discard BIO_free(bio)

  result = PEM_read_bio_PrivateKey(bio, nil, nil, nil)
  if result.isNil:
    raiseCertError("PEM_read_bio_PrivateKey failed for " & path)

proc loadCert(path: string): PX509 =
  let data = readFile(path)
  if data.len == 0:
    raise newException(CertError, "Empty certificate file: " & path)
  let bio = BIO_new_mem_buf(data.cstring, data.len.cint)
  if bio.isNil:
    raiseCertError("BIO_new_mem_buf failed")
  defer: discard BIO_free(bio)

  result = PEM_read_bio_X509(bio, nil, nil, nil)
  if result.isNil:
    raiseCertError("PEM_read_bio_X509 failed for " & path)

proc setRandomSerial(cert: PX509) =
  var bytes: array[16, uint8]
  if RAND_bytes(addr bytes[0], bytes.len.cint) != 1:
    raiseCertError("RAND_bytes failed")
  # Ensure positive non-zero ASN.1 INTEGER
  bytes[0] = bytes[0] and 0x7F'u8
  bytes[15] = bytes[15] or 0x01'u8

  let bn = BN_bin2bn(addr bytes[0], bytes.len.cint, nil)
  if bn.isNil:
    raiseCertError("BN_bin2bn failed")
  defer: BN_free(bn)

  if BN_to_ASN1_INTEGER(bn, X509_get_serialNumber(cert)).isNil:
    raiseCertError("BN_to_ASN1_INTEGER failed")

proc addNameEntry(name: PX509_NAME, field, value: string) =
  if X509_NAME_add_entry_by_txt(name, field.cstring, MBSTRING_ASC,
                                value.cstring, value.len.cint, -1, 0) != 1:
    raiseCertError("X509_NAME_add_entry_by_txt failed for " & field)

proc addX509Ext(cert: PX509, issuerCert: PX509, extName, extValue: string) =
  let nid = OBJ_txt2nid(extName.cstring)
  if nid <= 0:
    raiseCertError("OBJ_txt2nid failed for " & extName)

  var ctx = default(X509V3_CTX)
  X509V3_set_ctx(addr ctx, issuerCert, cert, nil, nil, 0)

  let ext = X509V3_EXT_nconf_nid(nil, addr ctx, nid, extValue.cstring)
  if ext.isNil:
    raiseCertError("X509V3_EXT_nconf_nid failed for " & extName & "=" & extValue)
  defer: X509_EXTENSION_free(ext)

  if X509_add_ext(cert, ext, -1) != 1:
    raiseCertError("X509_add_ext failed for " & extName)

proc restrictDirPermissions(path: string) =
  when not defined(windows):
    try:
      setFilePermissions(path, {fpUserRead, fpUserWrite, fpUserExec})
    except CatchableError:
      discard

proc restrictSecretFilePermissions(path: string) =
  when not defined(windows):
    try:
      setFilePermissions(path, {fpUserRead, fpUserWrite})
    except CatchableError:
      discard

proc writeSecretFile(path: string, content: string) =
  ## Writes a private key file with mode 0600 on POSIX so it is never world-readable.
  when defined(windows):
    writeFile(path, content)
  else:
    let fd = posix.open(
      path.cstring,
      O_WRONLY or O_CREAT or O_TRUNC,
      Mode(0o600)
    )
    if fd < 0:
      raise newException(CertError, "Failed to open private key file for writing")
    defer: discard posix.close(fd)
    var written = 0
    while written < content.len:
      let n = posix.write(fd, unsafeAddr content[written], content.len - written)
      if n <= 0:
        raise newException(CertError, "Failed to write private key file")
      written += n
    restrictSecretFilePermissions(path)

proc isIpAddress*(host: string): bool =
  ## Checks whether `host` is a strict IPv4 or IPv6 literal (without zone IDs or whitespace).
  if host.len == 0 or host.len > 45:
    return false
  for ch in host:
    if ch notin {'0'..'9', 'a'..'f', 'A'..'F', '.', ':'}:
      return false
  try:
    discard parseIpAddress(host)
    result = true
  except CatchableError:
    result = false

proc isValidDnsHostname*(host: string): bool =
  ## Validates a strict RFC 1035/1123 ASCII DNS hostname (no commas, colons, spaces, or SAN directives).
  if host.len == 0 or host.len > 253:
    return false
  if host[0] == '.' or host[^1] == '.':
    return false
  let labels = host.split('.')
  if labels.len == 0:
    return false
  for label in labels:
    if label.len == 0 or label.len > 63:
      return false
    if label[0] == '-' or label[^1] == '-':
      return false
    for ch in label:
      if ch notin {'a'..'z', '0'..'9', '-'}:
        return false
  return true

proc isValidHostTarget*(host: string): bool =
  ## Returns true if `host` is a valid IP literal or RFC 1035/1123 DNS hostname.
  let clean = host.strip().toLowerAscii()
  if clean.len == 0:
    return false
  return isIpAddress(clean) or isValidDnsHostname(clean)

proc sha256HexPrefix(s: string, hexChars: int = 16): string =
  var digest: array[32, uint8]
  let dataPtr = if s.len > 0: cast[ptr uint8](unsafeAddr s[0]) else: nil
  discard SHA256(dataPtr, csize_t(s.len), addr digest[0])
  const hexDigits = "0123456789abcdef"
  let numBytes = min(32, (hexChars + 1) div 2)
  result = newStringOfCap(numBytes * 2)
  for i in 0 ..< numBytes:
    result.add(hexDigits[(digest[i] shr 4) and 0x0F'u8])
    result.add(hexDigits[digest[i] and 0x0F'u8])
  if result.len > hexChars:
    result.setLen(hexChars)

proc sanitizeHostFilename*(host: string): string =
  ## Converts a hostname or IP into a safe, collision-free filename stem using a SHA-256 suffix.
  let clean = host.strip().toLowerAscii()
  var prefix = newStringOfCap(min(clean.len, 48))
  for ch in clean:
    if prefix.len >= 48:
      break
    if ch in {'a'..'z', '0'..'9', '.', '-'}:
      prefix.add(ch)
    else:
      prefix.add('_')
  if prefix.len == 0:
    prefix = "host"
  result = prefix & "_" & sha256HexPrefix(clean, 16)

proc isCachedLeafCertValid(leafCertPath: string, caCertPath: string): bool =
  ## Verifies that a cached leaf certificate is readable, currently within its validity window,
  ## and signed by the current Root CA.
  if not fileExists(leafCertPath) or not fileExists(caCertPath):
    return false
  try:
    let leafCert = loadCert(leafCertPath)
    defer: X509_free(leafCert)
    let caCert = loadCert(caCertPath)
    defer: X509_free(caCert)

    # X509_cmp_current_time returns > 0 if time is in the future, < 0 if in the past, 0 on error.
    if X509_cmp_current_time(X509_getm_notAfter(leafCert)) <= 0:
      return false
    if X509_cmp_current_time(X509_getm_notBefore(leafCert)) >= 0:
      return false

    let caPubKey = X509_get_pubkey(caCert)
    if caPubKey.isNil:
      return false
    defer: EVP_PKEY_free(caPubKey)

    return X509_verify(leafCert, caPubKey) == 1
  except CatchableError:
    return false

proc evictOldHostCerts(hostsDir: string, maxEntries: int) =
  ## Enforces a bounded disk cache in `hostsDir` by removing the oldest `.crt` files first.
  if maxEntries <= 0 or not dirExists(hostsDir):
    return
  var entries: seq[(times.Time, string)] = @[]
  for kind, path in walkDir(hostsDir):
    if kind == pcFile and path.endsWith(".crt"):
      try:
        entries.add((getLastModificationTime(path), path))
      except CatchableError:
        entries.add((fromUnix(0), path))
  if entries.len < maxEntries:
    return
  entries.sort(proc(a, b: (times.Time, string)): int = cmp(a[0], b[0]))
  let toRemove = entries.len - maxEntries + 1
  for i in 0 ..< min(toRemove, entries.len):
    try:
      removeFile(entries[i][1])
    except CatchableError:
      discard

proc ensureRootCa*(caDir: string): CertPair =
  ## Ensures a Root CA key (`ca.key`) and self-signed certificate (`ca.crt`) exist in `caDir`.
  acquire(certLock)
  defer: release(certLock)

  createDir(caDir)
  restrictDirPermissions(caDir)
  let caKey = caDir / "ca.key"
  let caCert = caDir / "ca.crt"

  if not (fileExists(caKey) and fileExists(caCert)):
    invalidateCaDirCacheLocked(caDir)
    # Generate 2048-bit RSA CA private key and self-signed Root CA cert valid for 10 years
    let pkey = generateRsaKey(2048)
    defer: EVP_PKEY_free(pkey)

    let cert = X509_new()
    if cert.isNil:
      raiseCertError("X509_new failed")
    defer: X509_free(cert)

    if X509_set_version(cert, 2) != 1:
      raiseCertError("X509_set_version failed")
    setRandomSerial(cert)

    if X509_gmtime_adj(X509_getm_notBefore(cert), -60).isNil:
      raiseCertError("X509_gmtime_adj(notBefore) failed")
    if X509_gmtime_adj(X509_getm_notAfter(cert), 3650 * SECONDS_PER_DAY).isNil:
      raiseCertError("X509_gmtime_adj(notAfter) failed")

    if X509_set_pubkey(cert, pkey) != 1:
      raiseCertError("X509_set_pubkey failed")

    let subj = X509_get_subject_name(cert)
    if subj.isNil:
      raiseCertError("X509_get_subject_name failed")
    addNameEntry(subj, "C", "US")
    addNameEntry(subj, "O", "Nimper Proxy MITM CA")
    addNameEntry(subj, "CN", "Nimper Proxy Root CA")

    if X509_set_issuer_name(cert, subj) != 1:
      raiseCertError("X509_set_issuer_name failed")

    addX509Ext(cert, cert, "basicConstraints", "critical,CA:TRUE")
    addX509Ext(cert, cert, "keyUsage", "critical,keyCertSign,cRLSign,digitalSignature")
    addX509Ext(cert, cert, "subjectKeyIdentifier", "hash")

    if X509_sign(cert, pkey, EVP_sha256()) <= 0:
      raiseCertError("X509_sign failed")

    writeSecretFile(caKey, pkeyToPem(pkey))
    writeFile(caCert, x509ToPem(cert))
  else:
    restrictSecretFilePermissions(caKey)

  # Also ensure a shared leaf private key exists so per-domain cert generation is fast
  let leafKey = caDir / "leaf.key"
  if not fileExists(leafKey):
    invalidateCaDirCacheLocked(caDir)
    let pkey = generateRsaKey(2048)
    defer: EVP_PKEY_free(pkey)
    writeSecretFile(leafKey, pkeyToPem(pkey))
  else:
    restrictSecretFilePermissions(leafKey)

  # Pre-populate in-memory CA/leaf key cache so subsequent host cert generation avoids disk I/O
  {.cast(gcsafe).}:
    if caDir notin caCache:
      inc globalCaGen
      caCache[caDir] = CachedCaState(
        caCert: loadCert(caCert),
        caPkey: loadPrivateKey(caKey),
        leafPkey: loadPrivateKey(leafKey),
        caGen: globalCaGen
      )

  result = CertPair(certPath: caCert, keyPath: caKey)

proc ensureCaStateLoadedLocked(caDir: string): ptr CachedCaState =
  ## Ensures `caCache[caDir]` is populated with parsed OpenSSL handles. Caller holds `certLock`.
  {.cast(gcsafe).}:
    if caDir notin caCache:
      inc globalCaGen
      caCache[caDir] = CachedCaState(
        caCert: loadCert(caDir / "ca.crt"),
        caPkey: loadPrivateKey(caDir / "ca.key"),
        leafPkey: loadPrivateKey(caDir / "leaf.key"),
        caGen: globalCaGen
      )
    result = addr caCache[caDir]

proc getOrCreateHostCertLocked(
  caDir: string,
  cleanHost: string,
  maxCachedCerts: int
): ptr CachedHostCert =
  ## Core cached lookup/generator. Caller must hold `certLock`.
  {.cast(gcsafe).}:
    let cacheKey = makeHostCacheKey(caDir, cleanHost)
    let nowUnix = getTime().toUnix()

    # Fast path: in-memory cache hit (zero disk I/O, zero PEM parse, zero X509_verify)
    if cacheKey in hostCertCache and caDir in caCache:
      let caGen = caCache[caDir].caGen
      let entryPtr = addr hostCertCache[cacheKey]
      if entryPtr.caGen == caGen and nowUnix < entryPtr.notAfterUnix - 60:
        inc lruClock
        entryPtr.lastTick = lruClock
        return entryPtr
      else:
        if not entryPtr.rawSslCtx.isNil:
          SslCtxFree(entryPtr.rawSslCtx)
        hostCertCache.del(cacheKey)

    let caState = ensureCaStateLoadedLocked(caDir)
    let safeName = sanitizeHostFilename(cleanHost)
    let hostsDir = caDir / "hosts"

    createDir(hostsDir)
    restrictDirPermissions(hostsDir)
    let leafKey = caDir / "leaf.key"
    let leafCert = hostsDir / (safeName & ".crt")
    let caCertPath = caDir / "ca.crt"

    if fileExists(leafCert) and fileExists(leafKey) and isCachedLeafCertValid(leafCert, caCertPath):
      evictMemoryHostCacheLocked(caDir, maxCachedCerts)
      inc lruClock
      hostCertCache[cacheKey] = CachedHostCert(
        pair: CertPair(certPath: leafCert, keyPath: leafKey),
        notAfterUnix: nowUnix + 820 * int64(SECONDS_PER_DAY),
        caGen: caState.caGen,
        lastTick: lruClock,
        rawSslCtx: nil
      )
      return addr hostCertCache[cacheKey]

    evictOldHostCerts(hostsDir, maxCachedCerts)
    evictMemoryHostCacheLocked(caDir, maxCachedCerts)

    let cert = X509_new()
    if cert.isNil:
      raiseCertError("X509_new failed")
    defer: X509_free(cert)

    if X509_set_version(cert, 2) != 1:
      raiseCertError("X509_set_version failed")
    setRandomSerial(cert)

    if X509_gmtime_adj(X509_getm_notBefore(cert), -60).isNil:
      raiseCertError("X509_gmtime_adj(notBefore) failed")
    if X509_gmtime_adj(X509_getm_notAfter(cert), 825 * SECONDS_PER_DAY).isNil:
      raiseCertError("X509_gmtime_adj(notAfter) failed")

    if X509_set_pubkey(cert, caState.leafPkey) != 1:
      raiseCertError("X509_set_pubkey failed")

    let cnHost = if cleanHost.len <= 64: cleanHost else: "nimper-proxy.local"
    let subj = X509_get_subject_name(cert)
    if subj.isNil:
      raiseCertError("X509_get_subject_name failed")
    addNameEntry(subj, "C", "US")
    addNameEntry(subj, "O", "Nimper Proxy")
    addNameEntry(subj, "CN", cnHost)

    let issuerName = X509_get_subject_name(caState.caCert)
    if issuerName.isNil:
      raiseCertError("X509_get_subject_name(caCert) failed")
    if X509_set_issuer_name(cert, issuerName) != 1:
      raiseCertError("X509_set_issuer_name failed")

    let sanEntry =
      if isIpAddress(cleanHost):
        "IP:" & cleanHost
      else:
        "DNS:" & cleanHost & ",DNS:*." & cleanHost

    addX509Ext(cert, caState.caCert, "authorityKeyIdentifier", "keyid,issuer")
    addX509Ext(cert, caState.caCert, "basicConstraints", "CA:FALSE")
    addX509Ext(cert, caState.caCert, "keyUsage", "digitalSignature, keyEncipherment")
    addX509Ext(cert, caState.caCert, "extendedKeyUsage", "serverAuth")
    addX509Ext(cert, caState.caCert, "subjectAltName", sanEntry)

    if X509_sign(cert, caState.caPkey, EVP_sha256()) <= 0:
      raiseCertError("X509_sign failed")

    writeFile(leafCert, x509ToPem(cert))
    inc lruClock
    hostCertCache[cacheKey] = CachedHostCert(
      pair: CertPair(certPath: leafCert, keyPath: leafKey),
      notAfterUnix: nowUnix + 824 * int64(SECONDS_PER_DAY),
      caGen: caState.caGen,
      lastTick: lruClock,
      rawSslCtx: nil
    )
    return addr hostCertCache[cacheKey]

proc getOrCreateHostCert*(
  caDir: string,
  host: string,
  maxCachedCerts: int = MaxCachedHostCerts
): CertPair =
  ## Returns the path to a signed leaf certificate and key for `host`, using an
  ## in-memory LRU cache backed by disk.
  let cleanHost = host.strip().toLowerAscii()
  if not isValidHostTarget(cleanHost):
    raise newException(CertError, "Invalid host target for MITM certificate")

  acquire(certLock)
  defer: release(certLock)
  let entryPtr = getOrCreateHostCertLocked(caDir, cleanHost, maxCachedCerts)
  result = entryPtr.pair

proc createServerSslContext*(certPair: CertPair): SslContext =
  ## Creates an OpenSSL server context using the leaf certificate and private key.
  result = newContext(
    protVersion = protSSLv23,
    verifyMode = CVerifyNone,
    certFile = certPair.certPath,
    keyFile = certPair.keyPath
  )

proc getOrCreateServerSslContext*(
  caDir: string,
  host: string,
  maxCachedCerts: int = MaxCachedHostCerts
): SslContext =
  ## Returns a thread-local `SslContext` backed by an atomically refcounted (`SSL_CTX_up_ref`)
  ## cached OpenSSL `SSL_CTX*`, avoiding repeated disk reads and PEM parsing per CONNECT.
  let cleanHost = host.strip().toLowerAscii()
  if not isValidHostTarget(cleanHost):
    raise newException(CertError, "Invalid host target for MITM certificate")

  var rawCtx: SslCtx = nil
  block:
    acquire(certLock)
    defer: release(certLock)
    let entryPtr = getOrCreateHostCertLocked(caDir, cleanHost, maxCachedCerts)
    if entryPtr.rawSslCtx.isNil:
      let tmpCtx = createServerSslContext(entryPtr.pair)
      if SSL_CTX_up_ref(tmpCtx.context) == 1:
        entryPtr.rawSslCtx = tmpCtx.context
      return tmpCtx
    if SSL_CTX_up_ref(entryPtr.rawSslCtx) == 1:
      rawCtx = entryPtr.rawSslCtx
    else:
      return createServerSslContext(entryPtr.pair)

  result = SslContext(context: rawCtx)
