"""Run a local Postgres+pgvector (no Docker) on 127.0.0.1:54329 until interrupted.
Trust auth, loopback only: for development and tests, never for real candidate data."""
import pathlib
import signal
import subprocess
import sys

import pgserver

root = pathlib.Path(__file__).resolve().parent.parent
data = root / ".local/pg"
binaries = pathlib.Path(pgserver.__file__).parent / "pginstall/bin"
if not (data / "PG_VERSION").exists():
    data.mkdir(parents=True, exist_ok=True)
    subprocess.run([binaries / "initdb", "-D", data, "-U", "postgres", "--auth=trust", "-E", "UTF8"], check=True, stdout=subprocess.DEVNULL)
proc = subprocess.Popen([binaries / "postgres", "-D", data, "-p", "54329", "-c", "listen_addresses=127.0.0.1", "-c", "unix_socket_directories="])
for s in (signal.SIGTERM, signal.SIGINT):
    signal.signal(s, lambda *_: proc.send_signal(signal.SIGINT))
print("postgresql://postgres@127.0.0.1:54329/postgres", flush=True)
sys.exit(proc.wait())
