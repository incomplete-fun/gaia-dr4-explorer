import { isValidSourceId } from "./ids";

export type Target = {id:string;note:string};
export type ObservingList = {name:string;targets:Target[]};

export function mergeTargets(previous:Target[], incoming:Target[]) {
  const merged=new Map(previous.map(t=>[t.id,t]));
  for (const t of incoming) {
    if (!isValidSourceId(t.id)) throw new Error("Invalid DR4 source ID: "+t.id);
    if (t.note || !merged.has(t.id)) merged.set(t.id,t);
  }
  return [...merged.values()];
}

export function importTargets(text:string):Target[] {
  const rows:string[][]=[];
  let fields:string[]=[], field="", quoted=false;
  text=text.replace(/^\uFEFF/,"").replace(/\r\n?/g,"\n");
  for (let i=0;i<text.length;i++) {
    const ch=text[i];
    if (quoted && ch==='"' && text[i+1]==='"') { field+='"'; i++; }
    else if (ch==='"') quoted=!quoted;
    else if (!quoted && (ch==="," || ch==="\n")) {
      fields.push(field); field="";
      if (ch==="\n") { rows.push(fields); fields=[]; }
    } else field+=ch;
  }
  if (quoted) throw new Error("Unclosed quoted CSV field.");
  fields.push(field);rows.push(fields);
  const nonempty=rows.filter(r=>r.some(s=>s.trim()));
  const head=nonempty[0]?.map(s=>s.trim().toLowerCase()) ?? [];
  const col=head.indexOf("source_id"), note=head.indexOf("note");
  const data=col<0 ? nonempty : nonempty.slice(1);
  if (!data.length) throw new Error("The CSV contains no targets.");
  return mergeTargets([],data.map(r=>({id:(r[col<0?0:col] ?? "").trim(),note:r[col<0?1:note] ?? ""})));
}

export function availabilityQuery(sp:URLSearchParams) {
  const ids=[...new Set((sp.get("ids") ?? "").split(","))].sort();
  if (ids.length>100 || ids.some(id=>!isValidSourceId(id))) throw new Error("Supply 1–100 valid DR4 identifiers.");
  return `SELECT f.source_id, f.has_epoch_xp, f.has_epoch_rvs, f.has_epoch_rv, f.has_epoch_photometry, g.radial_velocity
    FROM gaiadr4.all_source_flags AS f LEFT OUTER JOIN gaiadr4.gaia_source AS g ON f.source_id = g.source_id WHERE f.source_id IN (${ids.join(",")})`;
}
