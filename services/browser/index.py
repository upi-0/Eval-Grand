"""Backward-compatible CLI entrypoint for running `python services/browser/index.py`."""

from __future__ import annotations

from pathlib import Path
import sys

if __package__ in (None, ""):
    repo_root = str(Path(__file__).resolve().parents[2])
    if repo_root not in sys.path:
        sys.path.insert(0, repo_root)
    from services.browser.__main__ import main
else:
    from .__main__ import main


if __name__ == "__main__":
    main()
