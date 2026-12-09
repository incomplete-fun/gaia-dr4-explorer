"""Extract Table 2 of arXiv:2612.04279v1 and the orbit assessments in 2612.09953v1.
Usage: python3 scripts/build-bh-followup.py gaia.html followup.html
"""
import html
import json
import re
import sys
from pathlib import Path


def table(page, number):
    section = page.split(f"Table {number}:", 1)[1].split("</table>", 1)[0]
    section = re.sub(r'<math\b[^>]*alttext="([^"]*)"[^>]*>.*?</math>', r"\1", section, flags=re.S)
    for tr in re.findall(r"<tr\b[^>]*>(.*?)</tr>", section, re.S):
        yield [html.unescape(re.sub("<[^>]+>", "", td)).strip()
               for td in re.findall(r"<td\b[^>]*>(.*?)</td>", tr, re.S)]


gaia, follow = [Path(name).read_text() for name in sys.argv[1:]]
names = {n: sid for n, sid in re.findall(r"(\d+) = (\d{16,19})", gaia)}
for row in table(gaia, 1):
    if len(row) >= 2 and row[0].startswith("BH"):
        names["Gaia " + row[0].split()[0]] = row[1]
velocities = {}
for row in table(gaia, 2):
    if len(row) != 5 or row[2] not in ("F", "H", "S"):
        continue
    if row[0]:
        source = names[row[0].removesuffix("a")]
    mjd, rv, error = map(float, (row[1], row[3], row[4]))
    velocities.setdefault(source, []).append([mjd, rv, error, {"F":"FEROS","H":"HERMES","S":"SOPHIE"}[row[2]]])
assessments = {}
for row in table(follow, 2):
    if len(row) != 12 or not row[0].startswith("Gaia-BHOI"):
        continue
    status = row[-1].split("(")[0].strip()
    label = {"Consistent":"RV consistent", "Confirmed":"Orbit supported", "SB1 only":"RV-only orbit",
             "Dilution":"Companion light indicated", "Mild excess":"RV amplitude excess",
             "RV deficit":"RV amplitude deficit", "Tension":"Orbit in tension"}.get(status, "Inconclusive")
    assessments[row[1]] = label
if len(assessments) != 29 or len(velocities) != 15 or sum(map(len, velocities.values())) != 90:
    raise ValueError("Unexpected source tables")
Path("lib/black-holes/followup.json").write_text(json.dumps(dict(velocities=velocities, assessments=assessments), indent=2) + "\n")
