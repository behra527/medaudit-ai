"""Exclusive local runtime lock. Prevents a second API worker resetting live jobs."""

import os
from pathlib import Path


class WorkerGuard:
    def __init__(self, path: Path):
        self.path = path
        self.file = None

    def acquire(self):
        f = self.path.open("a+b")
        try:
            if os.name == "nt":
                import msvcrt

                f.seek(0, 2)
                if f.tell() == 0:
                    f.write(b"0")
                    f.flush()
                f.seek(0)
                msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl

                fcntl.flock(f.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError as e:
            f.close()
            raise RuntimeError(
                "Another MedAudit worker is already using this data directory. Stop it before starting another instance."
            ) from e
        self.file = f

    def close(self):
        if self.file:
            # OS releases lock on closing, including when process exits unexpectedly.
            self.file.close()
            self.file = None
