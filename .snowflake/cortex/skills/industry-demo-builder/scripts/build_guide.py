#!/usr/bin/env python3
"""Render a two-tab demo guide HTML from templates/docs/demo_guide_template.html and a content JSON file.

Usage: python3 build_guide.py <content.json> <output.html>
The content JSON schema is documented in references/demo-guide.md.
"""
import datetime
import json
import pathlib
import sys

HERE = pathlib.Path(__file__).resolve().parent
TEMPLATE = HERE.parent / "templates" / "docs" / "demo_guide_template.html"
SECTIONS = [
    ("architecture", "Architecture"), ("flow", "Demo flow"), ("live", "How live data works"),
    ("objects", "Object inventory"), ("prep", "Before you start"), ("talk-track", "Talk track"),
    ("questions", "CoWork questions"), ("faq", "Likely questions"), ("closing", "Close"),
]


def main(src: str, out: str) -> None:
    data = json.loads(pathlib.Path(src).read_text(encoding="utf-8"))
    meta = {
        "generated": datetime.date.today().isoformat(),
        "intent": f"Demo flow, architecture and talk track for {data['title']}",
        "dataSources": [{"type": "file", "path": p} for p in data.get("sources", [])],
        "sections": [
            {"id": i, "title": t, "producerNotes": "Static content rendered from the embedded demo-data JSON block; edit that block to update."}
            for i, t in SECTIONS
        ],
    }
    accent = data.get("accent", {"light": "#4d6b00", "dark": "#c6f432"})
    html = TEMPLATE.read_text(encoding="utf-8")
    # Keep "</" out of embedded JSON so it can never close the <script> element.
    payload = json.dumps(data, ensure_ascii=False, indent=1).replace("</", "<\\/")
    html = (html.replace("__TITLE__", data["title"])
                .replace("__ACCENT_LIGHT__", accent["light"])
                .replace("__ACCENT_DARK__", accent["dark"])
                .replace("__METADATA__", json.dumps(meta, indent=1))
                .replace("__DEMO_DATA__", payload))
    pathlib.Path(out).parent.mkdir(parents=True, exist_ok=True)
    pathlib.Path(out).write_text(html, encoding="utf-8")
    print(f"wrote {out}")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
