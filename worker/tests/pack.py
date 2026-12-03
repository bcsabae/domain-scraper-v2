from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

SEED_SQL = Path(__file__).resolve().parents[2] / "packs" / "hu-webshop" / "seed.sql"

_PROFILE_RE = re.compile(r"save_scrape_profile\(\$json\$(.*?)\$json\$", re.DOTALL)
_SIGNAL_BLOCK_RE = re.compile(r"select api_v1\.save_signal\(.*?\) as s\(", re.DOTALL)
_SIGNAL_ROW_START_RE = re.compile(r"^\s*\('", re.MULTILINE)
_SIGNAL_RE = re.compile(
    r"\('(?P<name>\w+)', '[^']*', '(?P<kind>\w+)',\s*"
    r"to_jsonb\((?:'(?P<plain>[^']*)'|\$v\$(?P<dollar>.*?)\$v\$)::text\), "
    r"(?P<fails_run>true|false)\)",
    re.DOTALL,
)


def _seed() -> str:
    return SEED_SQL.read_text(encoding="utf-8")


def pack_profile() -> dict[str, Any]:
    return json.loads(_PROFILE_RE.search(_seed()).group(1))["config"]


def _signal(match: re.Match[str]) -> dict[str, Any]:
    value = match.group("plain") if match.group("plain") is not None else match.group("dollar")
    return {
        "id": f"signal-{match.group('name')}",
        "name": match.group("name"),
        "field_key": match.group("name"),
        "kind": match.group("kind"),
        "value": value,
        "target": "html",
        "fails_run": match.group("fails_run") == "true",
    }


def pack_signals() -> list[dict[str, Any]]:
    block = _SIGNAL_BLOCK_RE.search(_seed()).group(0)
    matches = list(_SIGNAL_RE.finditer(block))
    rows = len(_SIGNAL_ROW_START_RE.findall(block))
    if len(matches) != rows:
        raise AssertionError(f"parsed {len(matches)} of {rows} save_signal rows in {SEED_SQL}")
    return [_signal(match) for match in matches]
