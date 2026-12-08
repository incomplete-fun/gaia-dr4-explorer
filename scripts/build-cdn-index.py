#!/usr/bin/env python3
"""Rebuild lib/server/cdn-index.json: which Parquet files ESA's Gaia DR4 bulk-download repository
holds for each product, per HEALPix region (see lib/server/cdn.ts). Run from the repository root:

    python3 scripts/build-cdn-index.py

Each product's file list comes from its _data_file_sizes.txt (or _MD5SUM.txt). Output format:
{ "<Section>/<Product>": { "<region>": "<sector>:<nparts>,<sector>:<nparts>,..." } }
"""
import collections
import json
import re
import urllib.request

BASE = "https://cdn.gea.esac.esa.int/Gaia/gdr4"
PRODUCTS = [
    "Source_environment/ResidualImage",
    "Spectroscopy/RvsMeanSpectrum",
    "Spectroscopy/XpContinuousMeanSpectrum",
    "Spectroscopy/RvsEpochParametersSingle",
    "Spectroscopy/RvsEpochParametersDouble",
    "Golden_sample/RvsEpochSpectrumGoldenSample",
    "Golden_sample/XpEpochSpectrumGoldenSample",
    "Photometry/EpochPhotometry",
    "Astrophysical_parameters/McmcSamplesGspPhot",
    "Golden_sample/EpochAstrometryGoldenSample",
]


def listing(path: str) -> str:
    for name in ("_data_file_sizes.txt", "_MD5SUM.txt"):
        try:
            with urllib.request.urlopen(f"{BASE}/{path}/{name}", timeout=120) as r:
                text = r.read().decode()
            if ".parquet" in text:
                return text
        except Exception:
            pass
    raise SystemExit(f"no file list for {path}")


out = {}
for path in PRODUCTS:
    prod = path.split("/")[1]
    parts = collections.defaultdict(lambda: collections.defaultdict(list))
    for m in re.finditer(rf"region=([0-9AB]+)/sector_(\d+)/{prod}_\1_(\d+)_(\d+)\.parquet", listing(path)):
        region, sector, sector2, part = m.groups()
        assert sector == sector2
        parts[region][int(sector)].append(int(part))
    index = {}
    for region, sectors in parts.items():
        spec = []
        for s in sorted(sectors):
            ps = sorted(sectors[s])
            assert ps == list(range(1, len(ps) + 1)), (path, region, s)
            spec.append(f"{s}:{len(ps)}")
        index[region] = ",".join(spec)
    assert index, f"no regional Parquet files for {path}"
    regions = set(index)
    assert not [r for r in regions if any(r[:k] in regions for k in range(1, len(r)))], "regions must be prefix-free"
    out[path] = index
    print(f"{path}: {len(index)} regions")

with open("lib/server/cdn-index.json", "w") as f:
    json.dump(out, f, separators=(",", ":"))
