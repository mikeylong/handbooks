#!/usr/bin/env python3
"""Open a full prose review or verify its completed history.

scan --input units.txt --review review.json
check --input units.txt --review review.json [--output report.json]

Use one nonblank UTF-8 line per reader-facing unit. Read the whole export
including passages with no flags. Complete reviewer, coverage (ordered,
inclusive start/end/note ranges), semantic observations, and each flag's
disposition (confirmed or dismissed) and reason. Record additional confirmed
issues in findings as unit/reason objects. Unit numbers start at one.

After editing the manuscript, export again and scan into the same review file.
Each new pass starts blank and binds the preceding review. Retain the private
review with the report. The checker verifies evidence of review. Only an editor
can judge the prose or establish that the export covers the whole book.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import unicodedata
from collections import Counter
from pathlib import Path

from runtime_support import atomic_write_text, safe_output_file


# Prompts for an editor, never automatic diagnoses. Preserve actual matches so
# a reader can find the wording even when a unit contains several sentences.
RULES = {
    "question": r"\?(?=$|[\s”’\"')\]])",
    "contrast": (
        r"[,—–]\s*not\b|\bnot (?:just|only|merely|about|so much)\b"
        r"|\b(?:rather than|less about|more than just)\b"
        r"|\b(?:isn['’]t|aren['’]t|wasn['’]t|weren['’]t|is not|are not) "
        r"[^.!?]{1,90}?(?:[.,—–]\s*(?:it['’]s|it is|they['’]re|they are|but)\b|[.]?\s+but\b)"
        r"|(?:^|[.!?]\s+)not [^.!?]{1,60}?[.]\s+(?:but|instead|it['’]s|it is)\b"
    ),
    "transition": (
        r"\b(?:in conclusion|in summary|to sum up|to recap|with that (?:being )?said"
        r"|having said that|that being said|let['’]s (?:dive|explore|take a look|unpack)"
        r"|it['’]s (?:important|worth) (?:to (?:note|remember)|noting|remembering)"
        r"|it is (?:important|worth) (?:to (?:note|remember)|noting|remembering)"
        r"|here['’]s (?:the thing|why|what matters|the catch|the takeaway)"
        r"|the (?:key |big )?takeaway|put (?:simply|another way)|in other words"
        r"|moreover|furthermore|ultimately|first and foremost|as we['’]ve seen)\b"
    ),
    "cliche": (
        r"\b(?:at the end of the day|at its core|in a nutshell|in today['’]s"
        r"|in (?:a|the) (?:fast[- ]paced|ever[- ]evolving|world of|realm of)"
        r"|game[- ]chang(?:er|ing)|unlock (?:the|your|new)|secret sauce|silver bullet"
        r"|move the needle|next level|north star|tip of the iceberg|low[- ]hanging fruit"
        r"|deep dive|dive deep|delve into|seamless(?:ly)?|cutting[- ]edge|paradigm shift"
        r"|a testament to|plays? a (?:pivotal|critical|crucial) role|one[- ]size[- ]fits[- ]all"
        r"|the devil is in the details|easier said than done|when it comes to)\b"
    ),
}
PATTERNS = {key: re.compile(value, re.IGNORECASE) for key, value in RULES.items()}
SEMANTIC = ("contrast", "repetition", "vagueness", "voice")


def require(condition, message):
    if not condition:
        raise ValueError(message)


def fields(item, keys, label):
    require(type(item) is dict and item.keys() == set(keys),
            f"{label} must contain exactly {', '.join(keys)}")


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result, f"Repeated JSON key {key!r}")
        result[key] = value
    return result


def digest(data):
    return hashlib.sha256(data).hexdigest()


def pass_hash(record):
    data = json.dumps(record, sort_keys=True, separators=(",", ":"), allow_nan=False)
    return digest(data.encode("utf-8"))


def normalized(text):
    return " ".join(unicodedata.normalize("NFKC", text).casefold().split())


def note(text, label):
    require(type(text) is str and len(set(re.findall(r"\w+", text.casefold()))) >= 2
            and normalized(text).strip(".!") not in {
                "no issues", "looks good", "no problems", "all good", "all clear",
                "not applicable", "no findings", "no flags", "no violations", "n/a",
            } and not re.search(r"\b(?:TODO|TBD|FIXME)\b", text, re.I),
            f"{label} needs a specific editorial observation")


def fresh_pass(data, previous):
    text = data.decode("utf-8")
    units = text.splitlines(keepends=True)
    require(units and all(line.strip() for line in units) and "\0" not in text,
            "Expected one nonblank text unit per line")
    flags = [
        {"unit": number, "rule": rule, "match": hit.group(), "disposition": "", "reason": ""}
        for number, line in enumerate(units, 1)
        for rule, pattern in PATTERNS.items()
        for hit in pattern.finditer(line.rstrip())
    ]
    return {
        "inputSha256": digest(data),
        "previousPassSha256": previous,
        "units": units,
        "flags": flags,
        "reviewer": "",
        "coverage": [],
        "semantic": dict.fromkeys(SEMANTIC, ""),
        "findings": [],
    }


def inspect_review(record, expected):
    """Return the unit numbers of every confirmed issue, including manual ones."""
    fields(record, expected, "Review pass")
    for key in ("inputSha256", "previousPassSha256", "units"):
        require(record[key] == expected[key], f"Invalid {key} in review history")
    reviewer = record["reviewer"]
    require(type(reviewer) is str and any(c.isalnum() for c in reviewer)
            and normalized(reviewer) not in {"todo", "tbd", "n/a", "unknown"},
            "Identify the reviewer")
    count = len(expected["units"])
    require(type(record["coverage"]) is list, "Coverage must be an array")
    start = 1
    for item in record["coverage"]:
        fields(item, ("start", "end", "note"), "Coverage range")
        require(type(item["start"]) is int and type(item["end"]) is int
                and item["start"] == start and start <= item["end"] <= count,
                f"Expected a contiguous coverage range starting at unit {start}")
        note(item["note"], f"Coverage from unit {start}")
        start = item["end"] + 1
    require(start == count + 1, f"Missing review coverage from unit {start} through {count}")
    fields(record["semantic"], SEMANTIC, "Semantic review")
    for category, observation in record["semantic"].items():
        note(observation, category)
    require(len({normalized(text) for text in record["semantic"].values()}) == len(SEMANTIC),
            "Record a separate observation for each semantic category")

    confirmed = []
    flags = record["flags"]
    require(type(flags) is list and len(flags) == len(expected["flags"]),
            "Flag count differs from the scan")
    for index, (flag, original) in enumerate(zip(flags, expected["flags"]), 1):
        fields(flag, original, f"Flag {index}")
        require(type(flag["unit"]) is int and all(
            flag[key] == original[key] for key in ("unit", "rule", "match")
        ), f"Flag {index} differs from the scan")
        require(flag["disposition"] in ("confirmed", "dismissed"),
                f"Flag {index} needs a confirmed or dismissed disposition")
        note(flag["reason"], f"Flag {index}")
        if flag["disposition"] == "confirmed":
            confirmed.append(flag["unit"])
    require(type(record["findings"]) is list, "Findings must be an array")
    for index, issue in enumerate(record["findings"], 1):
        fields(issue, ("unit", "reason"), f"Finding {index}")
        require(type(issue["unit"]) is int and 1 <= issue["unit"] <= count,
                f"Finding {index} must refer to a unit in this pass")
        note(issue["reason"], f"Finding {index}")
        confirmed.append(issue["unit"])
    return confirmed


def inspect_history(review):
    fields(review, ("schemaVersion", "passes"), "Review")
    require(type(review["schemaVersion"]) is int and review["schemaVersion"] == 1,
            "Unsupported review version")
    passes = review["passes"]
    require(type(passes) is list and passes, "Expected at least one review pass")
    history = []
    previous = None
    for index, record in enumerate(passes, 1):
        try:
            require(type(record) is dict and type(record.get("units")) is list
                    and all(type(line) is str for line in record["units"]),
                    "Missing text snapshot")
            stored = "".join(record["units"]).encode("utf-8")
            expected = fresh_pass(stored, previous)
            confirmed = inspect_review(record, expected)
            if index > 1:
                prior = passes[index - 2]
                check_revision(prior, record, history[-1]["confirmedUnits"])
                require(record["semantic"] != prior["semantic"] or record["coverage"] != prior["coverage"],
                        "Supply fresh observations for the revised prose")
            previous = pass_hash(record)
            history.append({
                "pass": index, "inputSha256": record["inputSha256"], "passSha256": previous,
                "units": len(record["units"]), "flags": len(record["flags"]),
                "confirmed": len(confirmed), "confirmedUnits": sorted(set(confirmed)),
            })
        except ValueError as error:
            raise ValueError(f"Pass {index} — {error}") from error
    return history


def check_revision(prior, current, confirmed_units):
    require(prior["inputSha256"] != current["inputSha256"], "No revised prose to review")
    before = [normalized(line) for line in prior["units"]]
    after = [normalized(line) for line in current["units"]]
    # Moving a flagged unit, or changing another unit, does not resolve it.
    removed = Counter(before) - Counter(after)
    for unit in confirmed_units:
        line = before[unit - 1]
        require(removed[line] > 0, f"Revise the confirmed issue in prior unit {unit}")
        removed[line] -= 1


def formatted(data):
    return json.dumps(data, indent=2, ensure_ascii=False, allow_nan=False) + "\n"


def audit(command, data, review_file):
    review = {"schemaVersion": 1, "passes": []}
    history = []
    if review_file.exists() or command == "check":
        raw = review_file.read_bytes()
        review = json.loads(raw.decode("utf-8"), object_pairs_hook=unique_object)
        history = inspect_history(review)
    if command == "scan":
        record = fresh_pass(data, history[-1]["passSha256"] if history else None)
        if history:
            check_revision(review["passes"][-1], record, history[-1]["confirmedUnits"])
        review["passes"].append(record)
        atomic_write_text(review_file, formatted(review), label="Prose review")
        return {
            "status": "needs-review", "pass": len(review["passes"]),
            "inputSha256": record["inputSha256"], "units": len(record["units"]),
            "flags": len(record["flags"]),
        }
    require(history[-1]["inputSha256"] == digest(data),
            "Stale review. Scan the current export and complete a fresh review")
    failures = []
    if history[-1]["confirmed"]:
        failures.append("Revise every confirmed issue, export, scan and review the whole text again")
    return {
        "status": "failed" if failures else "passed", "failures": failures,
        "inputSha256": digest(data), "reviewSha256": digest(raw), "passes": history,
        "confirmed": history[-1]["confirmed"],
    }


def same_path(first, second):
    # Case-insensitive filesystems and hard links can give one file two names.
    return first.resolve() == second.resolve() or (
        first.exists() and second.exists() and first.samefile(second)
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("command", choices=("scan", "check"))
    parser.add_argument("--input", required=True, type=Path)
    parser.add_argument("--review", required=True, type=Path)
    parser.add_argument("--output", type=Path, help="Save the check report as JSON")
    args = parser.parse_args()
    source = args.input.expanduser().resolve()
    review_file = args.review.expanduser()
    if review_file.is_symlink() or same_path(source, review_file):
        parser.error("Use a separate regular file for the review")
    output = None
    if args.output:
        if args.command != "check":
            parser.error("--output is only for check")
        output = safe_output_file(args.output, "Prose check report")
        if any(same_path(output, path) for path in (source, review_file)):
            parser.error("Report must be separate from input and review")
    try:
        report = audit(args.command, source.read_bytes(), review_file)
    except (OSError, ValueError, RecursionError) as error:
        report = {"status": "failed", "failures": [str(error)]}
    text = formatted(report)
    if output:
        atomic_write_text(output, text, label="Prose check report")
    print(text, end="")
    raise SystemExit(1 if report["status"] == "failed" else 0)


if __name__ == "__main__":
    main()
