"""Invoke the installed shared reader with this title's inputs."""
import os, sys
from pathlib import Path
root = Path(__file__).resolve().parents[1]
toolkit = Path(os.environ.get('HANDBOOK_PUBLISHING_TOOLKIT', root.parent / 'publish-evidence-backed-handbook'))
sys.path.insert(0, str(toolkit / 'scripts'))
from flowable_reader import main
main(root)
