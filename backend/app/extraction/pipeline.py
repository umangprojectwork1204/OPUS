"""Chooses and combines extractors.

- heuristic: rule-based only.
- ollama:    local LLM; falls back to heuristic if the model is unavailable.
- ensemble:  both; fields where they agree get high confidence, disagreements get low confidence
             and are flagged for human review (two independent methods as a reliability check)."""

import logging

from ..config import get_settings
from .base import ExtractionResult, FieldValue, normalise
from .heuristic import HeuristicExtractor
from .ollama import LlmUnavailable, OllamaExtractor

log = logging.getLogger("opus.extraction")


def _same(a, b) -> bool:
    return normalise(str(a)) == normalise(str(b))


def combine(primary: ExtractionResult, secondary: ExtractionResult) -> ExtractionResult:
    out = ExtractionResult(method=f"ensemble({primary.method}+{secondary.method})",
                           lines=primary.lines or secondary.lines,
                           warnings=primary.warnings + secondary.warnings)
    for k in set(primary.fields) | set(secondary.fields):
        a, b = primary.fields.get(k), secondary.fields.get(k)
        if a and b:
            if _same(a.value, b.value):
                out.fields[k] = FieldValue(a.value, max(a.confidence, b.confidence, 0.97), f"{a.source} · confirmed by {secondary.method}")
            else:
                best = a if a.confidence >= b.confidence else b
                out.fields[k] = FieldValue(best.value, 0.5, f"Methods disagree: “{a.value}” vs “{b.value}”")
        else:
            only = a or b
            out.fields[k] = FieldValue(only.value, min(only.confidence, 0.8), only.source + " · single method")
    return out


def extract_text(text: str, mode: str | None = None, llm: OllamaExtractor | None = None) -> ExtractionResult:
    mode = mode or get_settings().extractor
    heuristic = HeuristicExtractor().extract(text)
    if mode == "heuristic":
        return heuristic
    try:
        model_result = (llm or OllamaExtractor()).extract(text)
    except LlmUnavailable as e:
        log.warning("LLM extraction unavailable, using heuristic: %s", e)
        heuristic.warnings.append("Local AI model unavailable — rule-based extraction used.")
        return heuristic
    return model_result if mode == "ollama" else combine(model_result, heuristic)
