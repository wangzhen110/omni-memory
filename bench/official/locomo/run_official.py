#!/usr/bin/env python3
"""Run the vendored official LoCoMo QA scorer over an Omni Memory report.

The official `task_eval/evaluation.py` imports `bert_score` at module import
time even though its F1/recall QA path never calls BERTScore. We inject a
module object whose `score()` raises, so a missing optional dependency cannot
silently change the QA metric. The scoring functions themselves are imported
from the unmodified vendored file.
"""
import argparse
import importlib.util
import json
import statistics
import sys
import types
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]


def load_official():
    stub = types.ModuleType("bert_score")
    def unavailable(*_args, **_kwargs):
        raise RuntimeError("BERTScore is not used by the official QA/F1 path")
    stub.score = unavailable
    sys.modules["bert_score"] = stub
    spec = importlib.util.spec_from_file_location("locomo_official_eval", Path(__file__).with_name("evaluation.py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--report", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--jsonl", default="")
    args = parser.parse_args()

    report = json.loads(Path(args.report).read_text(encoding="utf-8"))
    rows = report.get("records", [])
    if not rows:
        raise SystemExit("report has no records")

    qas = []
    for row in rows:
        qas.append({
            "answer": row.get("gold", ""),
            "prediction": row.get("answer", ""),
            "category": int(row.get("category", 0)),
            "evidence": row.get("evidence", []),
            "prediction_context": row.get("hits", []),
            "question": row.get("question", ""),
            "adversarial": bool(row.get("adversarial", False)),
        })

    if args.jsonl:
        Path(args.jsonl).write_text(
            "\n".join(json.dumps(row, ensure_ascii=False) for row in qas) + "\n",
            encoding="utf-8",
        )

    official = load_official()
    values, _lengths, recalls = official.eval_question_answering(qas, eval_key="prediction", metric="f1")

    by_category = {}
    for row, value in zip(qas, values):
        category = str(row["category"])
        bucket = by_category.setdefault(category, {"count": 0, "f1_sum": 0.0, "recall_sum": 0.0})
        bucket["count"] += 1
        bucket["f1_sum"] += float(value)
        bucket["recall_sum"] += float(recalls.pop(0) if recalls else 0.0)

    for bucket in by_category.values():
        bucket["f1"] = round(bucket.pop("f1_sum") / bucket["count"], 4)
        bucket["recall"] = round(bucket.pop("recall_sum") / bucket["count"], 4)

    result = {
        "benchmark": "LoCoMo QA",
        "scorer": "snap-research/locomo task_eval/evaluation.py (vendored, unmodified)",
        "evalKey": "prediction",
        "metric": "official F1 / recall",
        "samples": len(qas),
        "f1": round(statistics.fmean(float(value) for value in values), 4),
        "byCategory": dict(sorted(by_category.items(), key=lambda item: int(item[0]))),
        "sourceReport": str(Path(args.report)),
        "note": "BERTScore is not used by the official QA/F1 path; an import-time stub is injected only for the unused optional dependency.",
    }
    Path(args.out).write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
