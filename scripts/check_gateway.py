"""Run against disposable loopback-only data services. Requires Docker, Bun and installed workspaces."""
from pathlib import Path
import os
import secrets
import shutil

BUN = shutil.which("bun") or "bun"
import subprocess
import time

ROOT = Path(__file__).resolve().parents[1]


def docker(*args):
    return subprocess.check_output(["docker", *args], text=True).strip()


def integration():
    containers = []
    password = secrets.token_hex(16)

    def start(image, port, health, *options):
        cid = docker("run", "--rm", "-d", "-p", f"127.0.0.1::{port}", *options, image)
        containers.append(cid)
        for _ in range(40):
            if subprocess.run(["docker", "exec", cid, *health], capture_output=True).returncode == 0:
                return docker("port", cid, str(port)).split(":")[-1]
            time.sleep(0.5)
        raise RuntimeError(f"{image} did not become ready")

    try:
        pg = start("postgres:17-alpine", 5432, ["pg_isready", "-h", "127.0.0.1", "-U", "postgres"],
                   "-e", "POSTGRES_DB=warp_test", "-e", f"POSTGRES_PASSWORD={password}")
        redis = start("redis:7-alpine", 6379, ["redis-cli", "ping"])
        env = dict(os.environ, DATABASE_URL=f"postgresql://postgres:{password}@127.0.0.1:{pg}/warp_test",
                   REDIS_URL=f"redis://127.0.0.1:{redis}", GROQ_API_KEY="fixture-only")
        for action in [["generate"], ["db", "push"]]:
            subprocess.run([BUN, "x", "--no-install", "prisma", *action], cwd=ROOT/"packages/db",
                           env=env, check=True, timeout=90)
        subprocess.run([BUN, "run", "scripts/integration.ts"], cwd=ROOT/"apps/api-backend",
                       env=env, check=True, timeout=60)
    finally:
        for cid in containers:
            subprocess.run(["docker", "rm", "-f", cid], stdout=subprocess.DEVNULL)


if __name__ == "__main__":
    integration()
