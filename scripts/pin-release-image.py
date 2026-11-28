#!/usr/bin/env python3
"""Replace the existing digest pin in PudimMap's Deployment manifest."""
import argparse
from pathlib import Path
import re

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("manifest", type=Path)
parser.add_argument("repository")
parser.add_argument("digest")
args = parser.parse_args()

digest_pattern = r"sha256:[0-9a-f]{64}"
if not re.fullmatch(digest_pattern, args.digest):
    parser.error("expected a sha256 digest from the registry")

manifest = args.manifest.read_text(encoding="utf-8")
pattern = rf"^( +image: {re.escape(args.repository)}@){digest_pattern}$"
updated, matches = re.subn(pattern, lambda match: match[1] + args.digest, manifest, flags=re.M)
if matches != 1:
    parser.error("expected one digest-pinned PudimMap image in the deployment manifest")
if updated != manifest:
    args.manifest.write_text(updated, encoding="utf-8")
