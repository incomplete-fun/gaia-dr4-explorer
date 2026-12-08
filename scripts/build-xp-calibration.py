"""Rebuild the browser's DR4 basic calibration from the published GaiaXPy 3.0.0 wheel."""
import ast
import csv
import hashlib
import io
from pathlib import Path
import struct
import sys
from zipfile import ZipFile

wheel = Path(sys.argv[1]).read_bytes()
if hashlib.sha256(wheel).hexdigest() != "a0e475380899d93e9e36d4ab3515ed3903e6469180e91986bf45eca81fb7d96e":
    sys.exit("Expected the GaiaXPy 3.0.0 release wheel from PyPI")
out = Path(__file__).resolve().parents[1] / "public/calibration/dr4-basic-v1.bin"
with ZipFile(io.BytesIO(wheel)) as package, out.open("wb") as target:
    model = package.read("gaiaxpy/config/xp_filter/dr4/XpFilter_v461z-q15_v198u-q18.npz")
    with ZipFile(io.BytesIO(model)) as archive:
        for name in ("XpMerge/sampleMeanWavelengths", "XpMerge/bpWeights", "XpMerge/rpWeights",
                     "XpSampling/bpSampledBases", "XpSampling/rpSampledBases"):
            array = archive.read(f"config/{name}.npy")
            size = struct.unpack_from("<H", array, 8)[0]
            header = ast.literal_eval(array[10:10 + size].decode().strip())
            assert array[:8] == b"\x93NUMPY\x01\x00" and header["descr"] == "<f8" and not header["fortran_order"]
            target.write(array[10 + size:])
    table = package.read("gaiaxpy/config/input_correction/C5PPV-204_corrections.csv").decode().splitlines()
    bins = list(csv.DictReader(line for line in table if not line.startswith("#")))
    for band in ("bp", "rp"):
        for row in sorted((r for r in bins if r["xp"] == band), key=lambda r: float(r["mag_min"])):
            values = [float(row["mag_min"]), float(row["mag_max"]), *ast.literal_eval(row["corr"])]
            target.write(struct.pack(f"<{len(values)}d", *values))
