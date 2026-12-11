"""Bound only disposable local vector cache files. Caller holds the index lock."""

import re
import os

PAIR = re.compile(r"[a-f0-9-]{36}-[a-f0-9]{64}\.faiss\Z")
MAX_BYTES = 512 * 1024 * 1024
MAX_PAIRS = 64


def touch_pair(path):
    try:
        os.utime(path, None)
    except OSError:
        pass


def trim(folder, keep=None, max_bytes=MAX_BYTES, max_pairs=MAX_PAIRS):
    """Evict least-recently used pairs; never touch originals, backups or unknown names.

    Cache cleanup is best effort; a retained single entry may exceed a caller's
    custom budget. A failed unlink never compromises authoritative evidence.
    """
    entries = []
    try:
        for path in folder.iterdir():
            if not PAIR.fullmatch(path.name) or path.is_symlink() or not path.is_file():
                continue
            meta = path.with_suffix(".json")
            if meta.is_symlink():
                continue
            st = path.stat()
            size = st.st_size + (meta.stat().st_size if meta.is_file() else 0)
            entries.append((st.st_mtime_ns, path, meta, size))
    except OSError:
        return
    total = sum(e[3] for e in entries)
    count = len(entries)
    for _, path, meta, size in sorted(entries):
        if total <= max_bytes and count <= max_pairs:
            break
        if path == keep:
            continue
        try:
            path.unlink()
        except OSError:
            continue
        try:
            meta.unlink(missing_ok=True)
        except OSError:
            pass
        count -= 1
        total -= size
