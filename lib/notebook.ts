import type { EpochPhot } from "./products";

export type FoldRecipe = {id:string;band:"G"|"BP"|"RP";period:number;harmonics:number;photometry:EpochPhot};
type ObjectData = Record<string,unknown>;
const pythonJson = (v:unknown) => "json.loads("+JSON.stringify(JSON.stringify(v,(_key,value)=>
  ArrayBuffer.isView(value) ? Array.from(value as unknown as ArrayLike<number>) : value)) +")";

const reader = `import json
import time
from urllib.parse import urlencode, urlsplit, urlunsplit, parse_qsl
from urllib.request import urlopen
import plotly.graph_objects as go

def retrieve(url):
    original = urlsplit(url)
    base = urlunsplit((original.scheme, original.netloc, original.path, '', ''))
    params = dict(parse_qsl(original.query))
    deadline = time.monotonic() + 480
    while time.monotonic() < deadline:
        with urlopen(base + '?' + urlencode(params), timeout=65) as response:
            body = json.load(response)
        if body.get('status') == 'done':
            return body['result']
        if body.get('status') != 'pending':
            raise RuntimeError(body.get('error', 'Unexpected archive response'))
        params = {'job': body['job']} if body.get('job') else {**params, 'poll': '1'}
        time.sleep(1)
    raise TimeoutError('Gaia query exceeded eight minutes')`;

const readBand = `def read_band(product, band):
    import math
    key = band.lower()
    tables = [tab for tab in product["tables"] if any(c["name"].lower() in ("g_obs_time", "band", "g_transit_time") for c in tab["columns"])]
    if not tables:
        raise ValueError("Archive returned no epoch photometry")
    table = max(tables, key=lambda tab: len(tab["rows"]))
    columns = [c["name"].lower() for c in table["columns"]]
    points = []
    for values in table["rows"]:
        row = dict(zip(columns, values))
        if "band" in row:
            if str(row["band"]).upper() != band:
                continue
            t, mag, flux, err = (row.get(k) for k in ("time", "mag", "flux", "flux_error"))
            rejected = row.get("rejected_by_photometry") or row.get("rejected_by_variability")
        else:
            def get(suffix, alt):
                value = row.get(key + suffix)
                return row.get(key + alt) if value is None and band == "G" else value
            t, mag = get("_obs_time", "_transit_time"), get("_mag", "_transit_mag")
            flux, err = get("_flux", "_transit_flux"), get("_flux_error", "_transit_flux_error")
            rejected = row.get(key + "_rejected") or (band == "G" and row.get("rejected_by_photometry"))
        if mag is None and flux is not None and flux > 0:
            mag = {"G":25.6874, "BP":25.3385, "RP":24.7479}[band] - 2.5 * math.log10(flux)
        if t is not None and mag is not None and math.isfinite(mag):
            points.append([t, mag, 2.5/math.log(10)*err/flux if flux and err else None, bool(rejected)])
    return points`;

const foldPlot = `import numpy as np
points = read_band(product, band) if product is not None else saved_bands[band]
accepted = [p for p in points if include_rejected or not p[3]]
if not accepted or period_days <= 0:
    raise ValueError("Choose a populated band and a positive period")
t, mag, errors = (np.array([p[i] for p in accepted], dtype=float) for i in range(3))
phase = ((t-t.min())/period_days) % 1
weight = np.ones_like(errors)
np.divide(1, errors, out=weight, where=np.isfinite(errors) & (errors > 0))
def design(ph):
    columns = [np.ones_like(ph)]
    for h in range(1, harmonics+1):
        angle = 2*np.pi*h*ph
        columns.extend([np.cos(angle), np.sin(angle)])
    return np.column_stack(columns)
X = design(phase)
coef, _, rank, _ = np.linalg.lstsq(X*weight[:,None], mag*weight, rcond=None)
figure = go.Figure()
for cycle in [0,1]:
    figure.add_scatter(x=phase+cycle,y=mag,mode="markers",name=band,showlegend=cycle==0)
if rank == X.shape[1]:
    grid = np.linspace(0,1,201)
    fit = design(grid) @ coef
    figure.add_scatter(x=np.r_[grid,grid+1],y=np.r_[fit,fit],mode="lines",name="Fourier fit")
figure.update_layout(xaxis_title="Phase", yaxis_title=band+" (mag)", yaxis_autorange="reversed")
figure.show()`;

export function plotNotebook(title:string,view:string,data:ObjectData[],layout:ObjectData,requests:string[],fold?:FoldRecipe) {
  const cells:{id:string;cell_type:string;metadata:ObjectData;source:string[];execution_count?:null;outputs?:unknown[]}[]=[];
  function cell(kind:"markdown"|"code",body:string) {
    cells.push({id:"gaia-"+(cells.length+1),cell_type:kind,metadata:{},source:body.match(/[^\n]*\n|[^\n]+$/g) ?? [],
      ...(kind==="code"?{execution_count:null,outputs:[]}: {})});
  }
  cell("markdown","# "+title+"\n\nGaia DR4 Explorer · ESA/Gaia/DPAC\n\nOriginal view: "+view+"\n\nRun with Python 3 and Plotly"+(fold?" and NumPy":"")+".");
  cell("code",reader);
  cell("markdown","## Exported figure\nThe plotted data and layout are embedded so the figure can be opened offline.");
  cell("code","snapshot = "+pythonJson({data,layout})+"\ngo.Figure(snapshot, skip_invalid=True).show()");
  if (fold) {
    const url=new URL("/api/datalink",view);
    url.search=new URLSearchParams({type:"EPOCH_PHOTOMETRY",id:fold.id,v:"2"}).toString();
    const bands=Object.fromEntries((["G","BP","RP"] as const).map(b=>{
      const s=fold.photometry[b];return [b,s.t.map((t,i)=>[t,s.mag[i],s.magErr[i],s.rejected[i]])];
    }));
    cell("markdown","## Recompute the folded light curve\nChange the band, period, quality selection or harmonic count and rerun. The archive reader uses this Explorer deployment. If it is unavailable the exported epoch measurements are used.");
    cell("code",`band = ${JSON.stringify(fold.band)}\nperiod_days = ${fold.period}\nharmonics = ${fold.harmonics}\ninclude_rejected = False\nsaved_bands = ${pythonJson(bands)}
try:
    product = retrieve(${JSON.stringify(url.href)})
except (OSError, RuntimeError, TimeoutError, ValueError) as error:
    print("Using exported epoch measurements:", error)
    product = None`);
    cell("code",readBand);
    cell("code",foldPlot);
  } else if (requests.length) {
    cell("markdown","## Retrieve catalogue inputs\nThese requests were used in the current explorer view. Select a request to inspect or reuse the original measurements.");
    cell("code","requests_used = "+pythonJson(requests)+"\nfor index, url in enumerate(requests_used):\n    print(index, url)");
    cell("code","try:\n    archive_data = retrieve(requests_used[0])\n    print(archive_data.keys())\nexcept OSError as error:\n    print('Archive unavailable:', error)");
  }
  return {nbformat:4,nbformat_minor:5,metadata:{kernelspec:{display_name:"Python 3",language:"python",name:"python3"},language_info:{name:"python"}},cells};
}
