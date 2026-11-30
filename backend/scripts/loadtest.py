"""Small, dependency-light load test (httpx + threads). Read-heavy mix typical for an AP team.

    python scripts/loadtest.py --base http://localhost:8000 --users 10 --seconds 20

Results depend entirely on the machine; record them together with the hardware used.
"""

import argparse
import random
import statistics
import threading
import time

import httpx

MIX = [("GET", "/api/v1/invoices?limit=50", 5), ("GET", "/api/v1/invoices/{id}", 4), ("GET", "/api/v1/analytics/overview", 1)]


def main() -> None:
    a = argparse.ArgumentParser()
    a.add_argument("--base", default="http://localhost:8000")
    a.add_argument("--users", type=int, default=10)
    a.add_argument("--seconds", type=int, default=20)
    a.add_argument("--email", default="miriam.koch@musterwerk.example")
    a.add_argument("--password", default="OpusDemo2026!")
    args = a.parse_args()

    token = httpx.post(f"{args.base}/api/v1/auth/login", json={"email": args.email, "password": args.password}).json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}
    ids = [i["id"] for i in httpx.get(f"{args.base}/api/v1/invoices?limit=200", headers=headers).json()["items"]]
    weighted = [m for m in MIX for _ in range(m[2])]
    lat: dict[str, list[float]] = {p: [] for _, p, _ in MIX}
    errors = [0]
    lock = threading.Lock()
    stop = time.monotonic() + args.seconds

    def worker():
        with httpx.Client(base_url=args.base, headers=headers, timeout=30) as c:
            while time.monotonic() < stop:
                method, path, _ = random.choice(weighted)
                url = path.replace("{id}", random.choice(ids))
                t = time.perf_counter()
                r = c.request(method, url)
                dt = (time.perf_counter() - t) * 1000
                with lock:
                    lat[path].append(dt)
                    if r.status_code >= 400:
                        errors[0] += 1

    threads = [threading.Thread(target=worker) for _ in range(args.users)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()

    total = sum(len(v) for v in lat.values())
    print(f"{args.users} concurrent users, {args.seconds}s, {len(ids)} invoices in tenant")
    print(f"total requests: {total}  throughput: {total / args.seconds:.1f} req/s  errors: {errors[0]}")
    print(f"{'endpoint':38} {'n':>6} {'p50 ms':>8} {'p95 ms':>8} {'p99 ms':>8}")
    for path, v in lat.items():
        if v:
            q = statistics.quantiles(v, n=100)
            print(f"{path:38} {len(v):>6} {statistics.median(v):>8.1f} {q[94]:>8.1f} {q[98]:>8.1f}")


if __name__ == "__main__":
    main()
