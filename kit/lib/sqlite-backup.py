"""Copies a SQLite database with SQLite's own backup API, for `kit sample export`.

    python sqlite-backup.py <database> <copy>

A plain file copy of a database the website's server is writing to can catch it halfway
through a write, or miss what is still in its write-ahead log. The backup API reads the
database through SQLite instead, in one step, so the copy is a consistent snapshot. The
database is opened read-only: nothing is written to it, and a server using it can go on
writing (in WAL mode), or waits only for that one read.

Needs no Django and no packages: any Python 3 runs it. Prints the copy's size and the time the
read took, as JSON between the kit's markers.
"""

import json
import sqlite3
import sys
import time
from pathlib import Path

BEGIN = "---KIT-JSON-BEGIN---"
END = "---KIT-JSON-END---"


def backup(source, target):
    source = Path(source).resolve()
    target = Path(target)
    if target.exists():
        raise SystemExit(f"{target} already exists: the copy must be a new file.")
    # mode=ro: SQLite refuses every write through this connection
    src = sqlite3.connect(f"{source.as_uri()}?mode=ro", uri=True)
    try:
        dst = sqlite3.connect(target)
        try:
            started = time.monotonic()
            src.backup(dst)  # every page in one step: one consistent read
            took = time.monotonic() - started
        finally:
            dst.close()
    finally:
        src.close()
    return {"bytes": target.stat().st_size, "ms": round(took * 1000)}


def main(argv):
    if len(argv) != 2:
        print("Usage: sqlite-backup.py <database> <copy>", file=sys.stderr)
        return 2
    result = backup(*argv)
    print(BEGIN)
    print(json.dumps(result))
    print(END)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
