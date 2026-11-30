"""Logging and metrics (free, no external service needed).

- Structured JSON logs (OPUS_LOG_FORMAT=json) with correlation IDs; no request bodies, tokens or personal data.
- In-process Prometheus metrics at /metrics (request count, latency histogram, errors by route).
  Protect with OPUS_METRICS_TOKEN in production.
"""

import json
import logging
import threading
import time
from collections import defaultdict

BUCKETS = (0.025, 0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0)


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        out = {"ts": self.formatTime(record, "%Y-%m-%dT%H:%M:%S"), "level": record.levelname, "logger": record.name,
               "msg": record.getMessage()}
        for k in ("correlation_id", "method", "route", "status", "duration_ms"):
            if hasattr(record, k):
                out[k] = getattr(record, k)
        if record.exc_info:
            out["exc"] = self.formatException(record.exc_info)
        return json.dumps(out, ensure_ascii=False)


def configure_logging(fmt: str) -> None:
    handler = logging.StreamHandler()
    handler.setFormatter(JsonFormatter() if fmt == "json" else logging.Formatter("%(asctime)s %(levelname)s %(name)s %(message)s"))
    root = logging.getLogger()
    root.handlers[:] = [handler]
    root.setLevel(logging.INFO)
    logging.getLogger("uvicorn.access").disabled = True  # replaced by our access log with correlation IDs


class Metrics:
    def __init__(self):
        self._lock = threading.Lock()
        self.requests: dict[tuple[str, str, int], int] = defaultdict(int)
        self.latency: dict[tuple[str, str], list[int]] = defaultdict(lambda: [0] * (len(BUCKETS) + 1))
        self.latency_sum: dict[tuple[str, str], float] = defaultdict(float)
        self.started = time.time()

    def observe(self, method: str, route: str, status: int, seconds: float) -> None:
        with self._lock:
            self.requests[(method, route, status)] += 1
            b = self.latency[(method, route)]
            for i, le in enumerate(BUCKETS):
                if seconds <= le:
                    b[i] += 1
            b[-1] += 1
            self.latency_sum[(method, route)] += seconds

    def render(self) -> str:
        lines = ["# HELP opus_http_requests_total HTTP requests by route and status.", "# TYPE opus_http_requests_total counter"]
        with self._lock:
            for (m, r, s), n in sorted(self.requests.items()):
                lines.append(f'opus_http_requests_total{{method="{m}",route="{r}",status="{s}"}} {n}')
            lines += ["# HELP opus_http_request_duration_seconds Request latency.", "# TYPE opus_http_request_duration_seconds histogram"]
            for (m, r), b in sorted(self.latency.items()):
                for le, n in zip((*map(str, BUCKETS), "+Inf"), b, strict=True):
                    lines.append(f'opus_http_request_duration_seconds_bucket{{method="{m}",route="{r}",le="{le}"}} {n}')
                lines.append(f'opus_http_request_duration_seconds_sum{{method="{m}",route="{r}"}} {self.latency_sum[(m, r)]:.6f}')
                lines.append(f'opus_http_request_duration_seconds_count{{method="{m}",route="{r}"}} {b[-1]}')
        lines.append(f"opus_uptime_seconds {time.time() - self.started:.0f}")
        return "\n".join(lines) + "\n"


METRICS = Metrics()
