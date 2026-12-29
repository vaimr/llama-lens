#!/usr/bin/env python3
"""Verify docs/dashboard-visual-review.md covers every checklist ID.

Checks:
1. Every `id:` value from docs/research/ch1.yml and docs/research/ch2.yml
   appears in docs/dashboard-visual-review.md as a standalone token
   (ID-boundary regex, so e.g. "VS-001" does not falsely match inside
   "LL-VS-001").
2. Evidence gating: no matrix row whose status/disposition cell is `fixed`
   may have an empty or placeholder evidence cell.

Exits non-zero on missing IDs or evidence-gate violations; prints counts.
Usage: python3 scripts/check_review_ids.py
"""

import re
import sys
from pathlib import Path

try:
    import yaml
except ImportError:  # pragma: no cover
    print("ERROR: PyYAML is required (pip install pyyaml)", file=sys.stderr)
    sys.exit(2)

ROOT = Path(__file__).resolve().parent.parent
REVIEW = ROOT / "docs" / "dashboard-visual-review.md"
SOURCES = [
    ROOT / "docs" / "research" / "ch1.yml",
    ROOT / "docs" / "research" / "ch2.yml",
]

# Cells that count as "no evidence" for the fixed-row gate.
PLACEHOLDER_EVIDENCE = {"", "-", "--", "\u2014", "\u2013", "tbd", "todo", "pending", "n/a", "\u2014 none"}

# First-cell pattern of a matrix row: DH-001 ... or LL-VS-001 ...
MATRIX_ID_RE = re.compile(r"^(?:LL-)?(?:DH|SR|SP|IC|VS|I18|PH|TR|TC|AC)-\d{3}$")


def collect_ids(path: Path):
    """Return ordered list of `id:` values from a checklist YAML file."""
    data = yaml.safe_load(path.read_text(encoding="utf-8"))
    ids = []
    if isinstance(data, dict):
        for section in data.values():
            if isinstance(section, list):
                for item in section:
                    if isinstance(item, dict) and "id" in item:
                        ids.append(str(item["id"]).strip())
    return ids


def main() -> int:
    if not REVIEW.is_file():
        print(f"ERROR: review document not found: {REVIEW}", file=sys.stderr)
        return 2
    text = REVIEW.read_text(encoding="utf-8")

    errors = []
    total = 0
    per_source = []
    for src in SOURCES:
        if not src.is_file():
            errors.append(f"checklist source not found: {src}")
            per_source.append((src.name, 0, 0))
            continue
        ids = collect_ids(src)
        missing = []
        for rid in ids:
            # Standalone-token match: no adjacent word chars or hyphens.
            pattern = r"(?<![A-Za-z0-9-])" + re.escape(rid) + r"(?![A-Za-z0-9-])"
            if not re.search(pattern, text):
                missing.append(rid)
        total += len(ids)
        per_source.append((src.name, len(ids), len(ids) - len(missing)))
        for rid in missing:
            errors.append(f"{src.name}: ID {rid} not found in {REVIEW.name}")

    # Evidence gate: matrix rows with status 'fixed' must cite evidence.
    fixed_rows = 0
    evidence_violations = []
    for lineno, line in enumerate(text.splitlines(), 1):
        stripped = line.strip()
        if not stripped.startswith("|"):
            continue
        cells = [c.strip() for c in stripped.strip("|").split("|")]
        if not cells or not MATRIX_ID_RE.match(cells[0]):
            continue  # not a checklist matrix row (header, legend, findings table, ...)
        if not any(c.lower() == "fixed" for c in cells):
            continue
        fixed_rows += 1
        evidence = cells[-1]
        if evidence.lower() in PLACEHOLDER_EVIDENCE:
            evidence_violations.append(
                f"line {lineno}: row {cells[0]} is 'fixed' but evidence is empty/placeholder: {stripped[:120]!r}"
            )
    errors.extend(evidence_violations)

    # Report counts.
    for name, count, found in per_source:
        print(f"{name}: {found}/{count} IDs present")
    print(f"total: {total} checklist IDs; {fixed_rows} 'fixed' row(s) checked for evidence")

    if errors:
        print(f"\nFAILED with {len(errors)} problem(s):", file=sys.stderr)
        for err in errors:
            print(f"  - {err}", file=sys.stderr)
        return 1

    print("OK: every checklist ID is present and the evidence gate passes.")
    return 0


if __name__ == "__main__":
    sys.exit(main())