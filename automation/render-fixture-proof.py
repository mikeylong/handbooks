#!/usr/bin/env python3
"""Render exact, passed all-public fixture PDFs with Poppler and PDFKit.

This is a fixture-only proof runner, not a weekly review or release approval.
Every invocation requires a new output directory and retains failed phases.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import os
import re
import subprocess
import sys
import tempfile
import traceback
from datetime import datetime, timezone
from pathlib import Path

from pypdf import PdfReader

ROOT = Path(__file__).resolve().parent.parent
TOOLKIT = ROOT / "publish-evidence-backed-handbook"
sys.path.insert(0, str(TOOLKIT / "scripts"))
from runtime_support import find_program, sha256_file  # noqa: E402

def review_book_ids() -> set[str]:
    script = (
        "import {loadReviewScope} from './automation/lib/public-review-scope.mjs';"
        "const scope=loadReviewScope(process.cwd());"
        "if(!scope)throw Error('Frozen live public scope required');"
        "console.log(JSON.stringify(scope.liveIds));"
    )
    return set(json.loads(subprocess.check_output(
        [find_program('node'), '--input-type=module', '-e', script], cwd=ROOT, text=True
    )))


def timestamp() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def regular_file(value: str | Path) -> Path:
    path = Path(value).expanduser().absolute()
    if any(part.is_symlink() for part in (path, *path.parents)):
        raise ValueError(f"Input path may not contain a symlink: {path}")
    if not path.is_file():
        raise ValueError(f"Input must be a regular file: {path}")
    return path.resolve(strict=True)


def fresh_output(value: Path) -> Path:
    path = value.expanduser().absolute()
    if path.exists() or path.is_symlink():
        raise ValueError(f"Output must be a new directory: {path}")
    if not path.parent.is_dir() or any(part.is_symlink() for part in path.parents):
        raise ValueError(f"Output requires an existing, non-symlink parent: {path}")
    path = path.resolve(strict=False)
    allowed = (ROOT / "automation" / "validation", ROOT / "weekly-reviews", Path(tempfile.gettempdir()).resolve())
    if not any(path != base and path.is_relative_to(base) for base in allowed):
        raise ValueError("Output must be below automation/validation, weekly-reviews or the temporary directory")
    path.mkdir()
    return path


def write_json(path: Path, value: object) -> None:
    with path.open("x", encoding="utf-8") as stream:
        json.dump(value, stream, indent=2)
        stream.write("\n")


def pinned(path: Path) -> dict:
    return {"path": str(path), "sha256": sha256_file(path), "bytes": path.stat().st_size}


def check_pins(records: list[dict]) -> list[str]:
    errors = []
    for record in records:
        try:
            path = regular_file(record["path"])
            if sha256_file(path) != record["sha256"] or path.stat().st_size != record["bytes"]:
                errors.append(f"Pinned input changed: {path}")
        except (OSError, ValueError) as error:
            errors.append(str(error))
    return errors


def inputs(report_path: Path) -> tuple[dict, list[dict], list[dict]]:
    report = json.loads(report_path.read_text(encoding="utf-8"))
    if (report.get("kind") != "fresh-book-build-pipeline-fixtures"
            or report.get("status") != "passed"
            or report.get("fixtureOnly") is not True
            or report.get("publicationApproved") is not False):
        raise ValueError("Expected a passed, fixture-only all-public build report")
    books = report.get("books", [])
    public_ids = review_book_ids()
    if len(books) != len(public_ids) or {book.get("id") for book in books} != public_ids:
        raise ValueError("Build report must contain every resolved public book exactly once")
    records, pins, seen = [], [pinned(report_path)], set()
    for book in books:
        if (book.get("status") != "passed" or book.get("fixtureOnly") is not True
                or book.get("publicationApproved") is not False
                or book.get("protectedInputs") != "passed"):
            raise ValueError(f"Book build is incomplete or not protected: {book.get('id')}")
        identity = book["identity"]
        for theme in ("daytime", "lateNight"):
            pdf = regular_file(book["pdfs"][theme])
            page_map = regular_file(book["pageMaps"][theme])
            if not pdf.is_relative_to(report_path.parent) or not page_map.is_relative_to(report_path.parent):
                raise ValueError("Fixture PDFs and page maps must belong to the build report directory")
            if pdf in seen:
                raise ValueError(f"Duplicate fixture PDF: {pdf}")
            seen.add(pdf)
            pdf_pin, map_pin = pinned(pdf), pinned(page_map)
            measured = json.loads(page_map.read_text(encoding="utf-8"))
            edition = measured.get("edition", {})
            pages = measured.get("pages", [])
            if (measured.get("sha256") != pdf_pin["sha256"]
                    or measured.get("pdfSha256") != pdf_pin["sha256"]
                    or measured.get("book") != book["id"]
                    or edition.get("id") != book["id"]
                    or edition.get("version") != identity["version"]
                    or edition.get("date") != identity["date"]
                    or len(pages) != identity["pages"]
                    or [page.get("pdfPage") for page in pages] != list(range(1, len(pages) + 1))):
                raise ValueError(f"Page map does not bind the exact fixture edition: {page_map}")
            if theme == "daytime" and identity["sha256"] != pdf_pin["sha256"]:
                raise ValueError(f"Daytime PDF differs from the build report: {pdf}")
            if len(PdfReader(pdf, strict=True).pages) != identity["pages"]:
                raise ValueError(f"Measured PDF page count differs: {pdf}")
            pins.extend((pdf_pin, map_pin))
            records.append({
                "book": book["id"], "theme": theme, "mode": book["mode"],
                "identity": identity, "pdf": str(pdf), "sha256": pdf_pin["sha256"],
                "bytes": pdf_pin["bytes"], "pages": identity["pages"],
                "pageMap": map_pin,
            })
    return report, records, pins


def run(command: list[str], log: Path) -> None:
    with log.open("x", encoding="utf-8") as stream:
        result = subprocess.run(command, stdout=stream, stderr=subprocess.STDOUT, check=False)
    if result.returncode:
        raise RuntimeError(f"Command exited {result.returncode}; see {log}")


def ordered_pages(directory: Path, expected: int) -> list[Path]:
    found = []
    for path in directory.glob("page-*.png"):
        match = re.fullmatch(r"page-(\d+)\.png", path.name)
        if not match or not path.is_file() or path.is_symlink():
            raise ValueError(f"Invalid rendered page: {path}")
        found.append((int(match[1]), path))
    found.sort()
    if [number for number, _ in found] != list(range(1, expected + 1)):
        raise ValueError(f"Missing, duplicate or unexpected rendered pages in {directory}")
    return [path for _, path in found]


def montage(images: list[Path], destination: Path, log: Path, magick: str, font: Path) -> None:
    run([magick, "montage", "-font", str(font), *map(str, images),
         "-thumbnail", "300x420", "-tile", "4x", "-geometry", "+14+18",
         "-background", "#d8d8d8", "-depth", "8", str(destination)], log)
    if not destination.is_file() or destination.stat().st_size == 0:
        raise RuntimeError(f"Missing contact sheet: {destination}")


def render(record: dict, output: Path, pdfkit: Path, dpi: int, magick: str, font: Path) -> dict:
    result = {**record, "status": "failed", "renderers": [], "startedAt": timestamp()}
    name = record["book"] + "-" + ("late-night" if record["theme"] == "lateNight" else "daytime")
    folder = output / name
    folder.mkdir()
    phase = "pre-render-pdf-hash"
    try:
        if sha256_file(Path(record["pdf"])) != record["sha256"]:
            raise ValueError("PDF changed before rendering")
        for renderer, command in (
            ("poppler", [sys.executable, str(TOOLKIT / "scripts/render-proof.py"),
                         "--pdf", record["pdf"], "--output-dir", str(folder / "poppler"),
                         "--dpi", str(dpi), "--contact-sheet"]),
            ("pdfkit", [str(pdfkit), "--pdf", record["pdf"], "--output-dir",
                        str(folder / "pdfkit"), "--dpi", str(dpi)]),
        ):
            phase = renderer
            log = folder / f"{renderer}.log"
            print(f"Rendering {name}: {renderer} ({record['pages']} pages)", flush=True)
            run(command, log)
            directory = folder / renderer
            images = ordered_pages(directory, record["pages"])
            full_contact = directory / "contact-sheet.png"
            phase = renderer + "-contact-sheets"
            if renderer == "pdfkit":
                montage(images, full_contact, folder / "pdfkit-contact.log", magick, font)
            if not full_contact.is_file() or full_contact.stat().st_size == 0:
                raise RuntimeError(f"Missing full-document contact sheet: {full_contact}")
            chunks = []
            for offset in range(0, len(images), 16):
                last = min(offset + 16, len(images))
                contact = directory / f"contact-pages-{offset + 1:03d}-{last:03d}.png"
                montage(images[offset:last], contact,
                        folder / f"{renderer}-contact-{offset + 1:03d}-{last:03d}.log", magick, font)
                chunks.append(pinned(contact))
            manifest_path = folder / f"{renderer}-images.json"
            write_json(manifest_path, {"pdfSha256": record["sha256"], "renderer": renderer,
                                      "dpi": dpi, "images": [pinned(page) for page in images]})
            result["renderers"].append({
                "renderer": renderer, "status": "passed", "exitCode": 0,
                "pages": len(images), "directory": str(directory), "log": pinned(log),
                "imageManifest": pinned(manifest_path), "contactSheet": pinned(full_contact),
                "chunkContacts": chunks,
            })
            print(f"Completed {name}: {renderer}", flush=True)
        phase = "post-render-pdf-hash"
        if sha256_file(Path(record["pdf"])) != record["sha256"]:
            raise ValueError("PDF changed during rendering")
        result["status"] = "passed"
    except Exception as error:
        result["failedPhase"] = phase
        result["error"] = str(error)
        with (folder / "failure.log").open("x", encoding="utf-8") as stream:
            traceback.print_exc(file=stream)
        print(f"Failed {name}: {phase}: {error}", flush=True)
    result["finishedAt"] = timestamp()
    write_json(folder / "receipt.json", result)
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--book-build-report", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--pdfkit", type=Path, required=True)
    parser.add_argument("--dpi", type=int, default=144)
    parser.add_argument("--workers", type=int, default=2)
    args = parser.parse_args()
    if not 72 <= args.dpi <= 600 or not 1 <= args.workers <= 4:
        parser.error("DPI must be 72–600 and workers 1–4")
    output = fresh_output(args.output)
    report = {"schemaVersion": 1, "kind": "fresh-book-cross-renderer-fixture-proof",
              "status": "failed", "fixtureOnly": True, "publicationApproved": False,
              "startedAt": timestamp(), "dpi": args.dpi, "output": str(output),
              "artifacts": [], "limitations": [
                  "Rendering proves rasterization of the exact fixture PDFs, not visual acceptance.",
                  "Contact-sheet and selected-page inspection does not approve every opener at full size.",
                  "No new external research, weekly synchronization or production publication is approved."]}
    try:
        build_report = regular_file(args.book_build_report)
        pdfkit = regular_file(args.pdfkit)
        if not os.access(pdfkit, os.X_OK):
            raise ValueError(f"PDFKit renderer is not executable: {pdfkit}")
        magick, pdftoppm = find_program("magick"), find_program("pdftoppm")
        assert magick and pdftoppm
        font = regular_file(TOOLKIT / "assets/design-system/fonts/NotoSans-Regular.ttf")
        _, artifacts, pins = inputs(build_report)
        tools = [Path(__file__).resolve(), TOOLKIT / "scripts/render-proof.py",
                 TOOLKIT / "scripts/render-pdfkit.swift", TOOLKIT / "scripts/runtime_support.py",
                 pdfkit, Path(magick), Path(pdftoppm), font]
        pins.extend(pinned(regular_file(path)) for path in tools)
        report["bookBuildReport"] = pinned(build_report)
        report["inputPins"] = pins
        write_json(output / "input-pins.json", pins)
        with concurrent.futures.ThreadPoolExecutor(max_workers=args.workers) as workers:
            report["artifacts"] = list(workers.map(
                lambda item: render(item, output, pdfkit, args.dpi, magick, font), artifacts))
        report["pinErrors"] = check_pins(pins)
        report["pdfCount"] = len(report["artifacts"])
        report["pdfPages"] = sum(item["pages"] for item in report["artifacts"])
        report["renderedPageImages"] = sum(
            renderer["pages"] for item in report["artifacts"] for renderer in item["renderers"])
        report["contactSheets"] = sum(
            1 + len(renderer["chunkContacts"])
            for item in report["artifacts"] for renderer in item["renderers"])
        if all(item["status"] == "passed" for item in report["artifacts"]) and not report["pinErrors"]:
            report["status"] = "passed"
    except Exception as error:
        report["error"] = str(error)
        with (output / "failure.log").open("x", encoding="utf-8") as stream:
            traceback.print_exc(file=stream)
    report["finishedAt"] = timestamp()
    write_json(output / "results.json", report)
    print(json.dumps({key: report[key] for key in (
        "status", "output", "pdfCount", "pdfPages", "renderedPageImages", "contactSheets")
        if key in report}, indent=2), flush=True)
    return int(report["status"] != "passed")


if __name__ == "__main__":
    raise SystemExit(main())
