"""Build the private reader with the collection's shared converter."""
import os
import sys
from pathlib import Path

book = Path(__file__).resolve().parents[1]
override = os.environ.get("HANDBOOK_PUBLISHING_TOOLKIT")
if override:
    toolkit = Path(override)
else:
    toolkit = next((p / "publish-evidence-backed-handbook" for p in book.parents
                    if (p / "publish-evidence-backed-handbook/scripts/flowable_reader.py").is_file()), None)
    if toolkit is None:
        raise SystemExit("Set HANDBOOK_PUBLISHING_TOOLKIT to the local publishing toolkit.")
sys.path.insert(0, str(toolkit / "scripts"))
from flowable_reader import main

main(book)
