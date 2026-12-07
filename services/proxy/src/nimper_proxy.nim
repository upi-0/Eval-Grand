#
#          nimper-proxy — Main CLI Entry Point
#

import nimper
import nimper_proxy/[config, server]

proc main* {.gcsafe.} =
  var cfg: ProxyConfig
  try:
    cfg = parseCliConfig()
  except ValueError as e:
    stderr.writeLine("[nimper-proxy ERROR] " & e.msg)
    quit(2)

  if cfg.showHelp:
    echo formatHelpText()
    quit(0)

  if cfg.listTargets:
    echo formatTargetsTable()
    quit(0)

  try:
    validateProxyConfig(cfg)
  except ValueError as e:
    stderr.writeLine("[nimper-proxy ERROR] " & e.msg)
    quit(2)

  block:
    ensureGlobalInit()
    runProxyServer(cfg)

when isMainModule:
  main()
