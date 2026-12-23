"""Moves this computer from SQLite to PostgreSQL. Run by setup-postgres.bat, safe to repeat.

Installs PostgreSQL if it is missing, makes a database and an account just for
Chalak, and writes the connection to backend/.env, which Git ignores.
"""
import getpass
import glob
import os
import secrets
import subprocess
import sys
import time
from pathlib import Path

BACKEND = Path(__file__).resolve().parent.parent / "backend"
ENV = BACKEND / ".env"


def find():
    found = glob.glob(os.path.join(os.environ.get("ProgramFiles", r"C:\Program Files"), "PostgreSQL", "*", "bin", "psql.exe"))
    return max(found, key=lambda p: float(Path(p).parts[-3]), default=None)


def run(psql, password, sql, database="postgres", user="postgres"):
    env = {**os.environ, "PGPASSWORD": password, "PGCLIENTENCODING": "UTF8"}
    # The commands go in through standard input, so no password shows in the process list.
    return subprocess.run(
        [psql, "-h", "localhost", "-U", user, "-d", database, "-w", "-q", "-tA", "-v", "ON_ERROR_STOP=1"],
        env=env, input=sql, capture_output=True, text=True, encoding="utf-8",
    )


def install(password):
    print("  PostgreSQL is not installed. Installing it now; this takes a few minutes.")
    print("  Windows will ask for permission. Click Yes.\n")
    options = f"--mode unattended --unattendedmodeui none --disable-components stackbuilder,pgAdmin --superpassword {password} --serverport 5432"
    subprocess.run(
        ["winget", "install", "-e", "--id", "PostgreSQL.PostgreSQL.17", "--accept-package-agreements",
         "--accept-source-agreements", "--override", options],
    )


def main():
    if ENV.is_file() and "DATABASE_URL=postgres" in ENV.read_text(encoding="utf-8"):
        print("  PostgreSQL is already set up for Chalak.")
        return
    psql, password = find(), os.environ.get("PGPASSWORD", "")
    if psql is None:
        password = secrets.token_hex(16)
        # Saved first: if anything stops half way, the main password is not lost.
        keep = ENV.read_text(encoding="utf-8") if ENV.is_file() else ""
        ENV.write_text(keep + f"POSTGRES_SUPERUSER_PASSWORD={password}\n", encoding="utf-8")
        install(password)
        psql = find()
        if psql is None:
            sys.exit("  PostgreSQL could not be installed. Install it from https://www.postgresql.org/download/windows/ and try again.")
    elif not password and ENV.is_file():
        for line in ENV.read_text(encoding="utf-8").splitlines():
            if line.startswith("POSTGRES_SUPERUSER_PASSWORD="):
                password = line.split("=", 1)[1]
    for _ in range(3):
        for _ in range(10):
            result = run(psql, password, "SELECT 1")
            if result.returncode == 0 or "authentication failed" in result.stderr or "no password" in result.stderr:
                break
            time.sleep(2)  # the service may still be starting
        if result.returncode == 0:
            break
        if not sys.stdin.isatty():
            sys.exit(f"  PostgreSQL did not accept the connection: {result.stderr.strip()}")
        print("  PostgreSQL is installed already. Type the password you chose for the postgres user (it stays hidden).")
        password = getpass.getpass("  Password: ")
    else:
        sys.exit("  That password did not work.")
    mine = secrets.token_hex(16)
    exists = run(psql, password, "SELECT 1 FROM pg_roles WHERE rolname = 'chalak'").stdout.strip()
    steps = [f"{'ALTER' if exists else 'CREATE'} ROLE chalak LOGIN PASSWORD '{mine}';"]
    if not run(psql, password, "SELECT 1 FROM pg_database WHERE datname = 'chalak'").stdout.strip():
        steps.append("CREATE DATABASE chalak OWNER chalak ENCODING 'UTF8' TEMPLATE template0;")
    for sql in steps:
        result = run(psql, password, sql)
        if result.returncode:
            sys.exit(f"  Could not prepare the database: {result.stderr.strip()}")
    keep = ENV.read_text(encoding="utf-8") if ENV.is_file() else ""
    ENV.write_text(
        keep + f"DATABASE_URL=postgres://chalak:{mine}@localhost:5432/chalak\nPOSTGRES_BIN={Path(psql).parent}\n", encoding="utf-8"
    )
    print("  Connected. The settings are in backend\\.env")


main()
