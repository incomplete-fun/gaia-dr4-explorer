"""Extract Gaia DR4 documentation Table 15.7 from a local copy; write JSON on stdout."""
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import sys


class LensTable(HTMLParser):
    def __init__(self):
        super().__init__()
        self.rows = []
        self.selected = False
        self.cells = []
        self.cell = None
        self.math = None

    def handle_starttag(self, tag, attrs):
        if tag == "figure":
            self.selected = dict(attrs).get("id") == "tab:cu7var_ml_compact_lens_candidates"
        if tag == "tr":
            self.cells = []
        if tag in ("th", "td"):
            self.cell, self.math = [], None
        if tag == "math" and self.cell is not None:
            self.math = dict(attrs).get("alttext")

    def handle_data(self, data):
        if self.cell is not None:
            self.cell.append(data)

    def handle_endtag(self, tag):
        if tag in ("th", "td") and self.cell is not None:
            self.cells.append(self.math or "".join(self.cell).strip())
            self.cell = None
        if tag == "figure":
            self.selected = False
        if self.selected and tag == "tr" and len(self.cells) == 8 and self.cells[1].startswith("GaiaDR4-ULENS-"):
            source, event, name, mass = self.cells[:4]
            values = re.fullmatch(r"([\d.]+)_\{-([\d.]+)\}\^\{\+([\d.]+)\}", mass)
            if not values or not source.isdigit():
                raise ValueError(self.cells)
            median, minus, plus = map(float, values.groups())
            if median >= 1.4:  # The table also lists eight brown-dwarf lenses.
                self.rows.append(dict(source=source, event=event, name=name, median=median, minus=minus, plus=plus))


parser = LensTable()
parser.feed(Path(sys.argv[1]).read_text())
if len(parser.rows) != 28 or len({r["source"] for r in parser.rows}) != 28:
    raise ValueError("Expected the 28 different dark-lens candidates in Table 15.7")
print(json.dumps(parser.rows, indent=2, ensure_ascii=False))
