#!/usr/bin/env python3
"""Exercise the prose review CLI against disposable exports and review histories."""
from __future__ import annotations

import hashlib
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


SCRIPT = Path(__file__).with_name("prose-audit.py")
ORIGINAL = "Mark the gate, not the ramp.\nWhich exit stayed open?\n"
REVISION = "Mark the locked gate in red.\nWhich exit stayed open?\n"


class ReviewTests(unittest.TestCase):
    def setUp(self):
        workspace = tempfile.TemporaryDirectory(prefix="prose-audit-")
        self.addCleanup(workspace.cleanup)
        self.folder = Path(workspace.name)
        self.source = self.folder / "units.txt"
        self.review = self.folder / "review.json"
        self.report = self.folder / "check.json"

    def command(self, action, *args, ok=True):
        result = subprocess.run(
            [sys.executable, "-B", str(SCRIPT), action, "--input", str(self.source),
             "--review", str(self.review), *args],
            capture_output=True, text=True,
        )
        self.assertEqual(result.returncode, 0 if ok else 1, result.stdout + result.stderr)
        report = json.loads(result.stdout)
        self.assertEqual(report["status"], ("passed" if action == "check" else "needs-review")
                         if ok else "failed")
        if not ok:
            self.assertTrue(report["failures"])
        return report

    def scan(self, text=ORIGINAL):
        self.source.write_bytes(text.encode("utf-8"))
        self.command("scan")
        return self.load()

    def load(self):
        return json.loads(self.review.read_text(encoding="utf-8"))

    def save(self, review):
        self.review.write_text(json.dumps(review), encoding="utf-8")

    def complete(self, review, observation="The gate instruction identifies the object."):
        record = review["passes"][-1]
        record.update({
            "reviewer": "Fixture editor",
            "coverage": [{"start": 1, "end": len(record["units"]), "note": observation}],
            "semantic": {
                "contrast": "The locations refer to distinct exits.",
                "repetition": "The exit prompt adds a second task.",
                "vagueness": "The observer can identify the object.",
                "voice": "The instruction uses a direct imperative.",
            },
        })
        for flag in record["flags"]:
            flag.update(disposition="dismissed", reason="The observer answers the exit question.")
        self.save(review)
        return record

    def test_scan_prompts_and_literal_controls(self):
        review = self.scan(
            "If the bridge rises, take the stairs.\nTime: 20 seconds.\n"
            "It isn’t luck. It’s timing.\nIn conclusion, try the ramp.\n"
            "Find a silver bullet.\nWhich gate? Which ramp?\n"
            "Practice the route, not the jump.\n"
        )
        flags = review["passes"][0]["flags"]
        self.assertEqual([(flag["unit"], flag["rule"]) for flag in flags], [
            (3, "contrast"), (4, "transition"), (5, "cliche"),
            (6, "question"), (6, "question"), (7, "contrast"),
        ])
        self.assertTrue(all(flag["disposition"] == flag["reason"] == "" for flag in flags))
        self.command("check", ok=False)

    def test_no_flags_still_requires_review_and_binds_exact_export(self):
        review = self.scan("Mark the gate.\r\nCount exits.")
        self.assertEqual(review["passes"][0]["flags"], [])
        self.command("check", ok=False)
        self.complete(review)
        result = self.command("check", "--output", self.report)
        self.assertEqual(json.loads(self.report.read_text()), result)
        self.assertEqual(result["inputSha256"], hashlib.sha256(self.source.read_bytes()).hexdigest())
        self.assertEqual(result["reviewSha256"], hashlib.sha256(self.review.read_bytes()).hexdigest())
        self.source.write_bytes(b"Mark the gate.\nCount exits.")
        self.command("check", "--output", self.report, ok=False)
        self.assertEqual(json.loads(self.report.read_text())["status"], "failed")
        self.command("scan")
        self.complete(self.load(), "Both instructions survive the change of line endings.")
        self.command("check")

    def test_manual_issue_requires_revision_and_independent_reread(self):
        review = self.scan("Indicate it.\nCount exits.\n")
        first = self.complete(review)
        first["findings"].append({"unit": 1, "reason": "The pronoun lacks a referent."})
        self.save(review)
        failed = self.command("check", ok=False)
        self.assertEqual(failed["confirmed"], 1)
        self.source.write_bytes(b"Count open exits.\n  Indicate   it. \n")
        before = self.review.read_bytes()
        self.command("scan", ok=False)
        self.assertEqual(before, self.review.read_bytes())
        new = self.scan("Mark the gate.\nCount exits.\n")
        self.assertEqual(new["passes"][0], first)
        second = new["passes"][1]
        self.assertEqual(second["previousPassSha256"], failed["passes"][0]["passSha256"])
        self.assertFalse(second["findings"] or second["coverage"] or second["reviewer"])
        self.assertFalse(any(second["semantic"].values()))
        self.command("check", ok=False)
        self.complete(new)
        self.command("check", ok=False)  # Unchanged prior observations.
        self.complete(new, "The instruction now names the gate explicitly.")
        result = self.command("check")
        self.assertEqual([item["confirmed"] for item in result["passes"]], [1, 0])

    def test_multiple_revisions_and_hash_chain(self):
        first = self.scan()
        record = self.complete(first)
        record["flags"][0].update(disposition="confirmed", reason="The ramp adds no instruction.")
        self.save(first)
        self.command("check", ok=False)
        self.command("scan", ok=False)
        second = self.scan(REVISION)
        self.assertEqual(second["passes"][-1]["flags"][0]["disposition"], "")
        record = self.complete(second, "The revised prompt names the locked gate.")
        record["flags"][0].update(disposition="confirmed", reason="The prompt repeats the exercise.")
        self.save(second)
        self.command("check", ok=False)
        third = self.scan("Mark the locked gate in red.\nCount open exits.\n")
        self.complete(third, "The observer records an exit count.")
        self.command("check")
        fourth = self.scan("Mark the locked gate in red.\nCount both open exits.\n")
        self.command("check", ok=False)
        self.complete(fourth, "The observer checks both open exits.")
        self.assertEqual(len(self.command("check")["passes"]), 4)
        for change in (
            lambda passes: passes.pop(0),
            lambda passes: passes[0].update(reviewer="Different editor"),
            lambda passes: passes[1].update(previousPassSha256=None),
            lambda passes: passes[2]["units"].reverse(),
            lambda passes: passes[3]["units"].append("Hidden later edit.\n"),
        ):
            altered = json.loads(json.dumps(fourth))
            change(altered["passes"])
            self.save(altered)
            self.command("check", ok=False)

    def test_missing_or_forged_review_evidence(self):
        original = self.scan()
        self.complete(original)
        self.command("check")
        for change in (
            lambda record: record.update(reviewer=" "),
            lambda record: record.update(confirmed=0),
            lambda record: record.update(inputSha256="0" * 64),
            lambda record: record.update(coverage=[]),
            lambda record: record["coverage"][0].update(end=1),
            lambda record: record["coverage"][0].update(start=True),
            lambda record: record["coverage"].append(dict(record["coverage"][0])),
            lambda record: record["coverage"][0].update(note="Looks good"),
            lambda record: record["semantic"].pop("repetition"),
            lambda record: record["semantic"].update(voice=""),
            lambda record: record["semantic"].update(voice=record["semantic"]["contrast"]),
            lambda record: record["flags"].pop(),
            lambda record: record["flags"].reverse(),
            lambda record: record["flags"][0].update(unit=True),
            lambda record: record["flags"][0].update(match=""),
            lambda record: record["flags"][0].update(reason=""),
            lambda record: record["flags"][0].update(disposition="fixed"),
            lambda record: record["flags"][0].update(disposition=""),
            lambda record: record.update(findings=[{"unit": 3, "reason": "Outside export"}]),
            lambda record: record.update(findings=[{"unit": 1, "reason": "TBD"}]),
        ):
            with self.subTest(line=change.__code__.co_firstlineno):
                altered = json.loads(json.dumps(original))
                change(altered["passes"][0])
                self.save(altered)
                self.command("check", ok=False)

    def test_aliases_cannot_replace_review_or_source_even_on_failure(self):
        self.scan()
        for target in (self.source, self.review):
            original = target.read_bytes()
            link = self.folder / (target.name + ".alias")
            link.hardlink_to(target)
            aliases = [link]
            upper = target.with_name(target.name.upper())
            if upper.exists() and upper.samefile(target):
                aliases.append(upper)
            for alias in aliases:
                with self.subTest(alias=alias):
                    result = subprocess.run(
                        [sys.executable, "-B", str(SCRIPT), "check", "--input", str(self.source),
                         "--review", str(self.review), "--output", str(alias)],
                        capture_output=True, text=True,
                    )
                    self.assertEqual(result.returncode, 2, result.stderr)
                    self.assertIn("Report must be separate", result.stderr)
                    self.assertEqual(alias.read_bytes(), original)
                    self.assertEqual(target.read_bytes(), original)

    def test_reject_invalid_input_or_incomplete_history_without_overwriting(self):
        for data in (b"", b"\xff", b"\n", b"First\n \nLast", b"\x00"):
            self.source.write_bytes(data)
            self.command("scan", ok=False)
            self.assertFalse(self.review.exists())
        self.scan()
        self.source.write_bytes(REVISION.encode())
        pending = self.review.read_bytes()
        self.command("scan", ok=False)
        self.assertEqual(self.review.read_bytes(), pending)
        for raw in (b"{", b"null", b'{"passes":[],"schemaVersion":1}',
                    b'{"passes":[],"passes":[],"schemaVersion":1}'):
            self.review.write_bytes(raw)
            self.command("scan", ok=False)
            self.assertEqual(self.review.read_bytes(), raw)


if __name__ == "__main__":
    unittest.main()
