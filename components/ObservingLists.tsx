"use client";
import Link from "next/link";
import { useEffect,useId,useState } from "react";
import { editList,useObservingLists } from "@/lib/client/observing-lists";
import { importTargets,mergeTargets,type Target } from "@/lib/observing-lists";
import { createLimiter,tapQuery } from "@/lib/client/api";
import { truthy } from "@/lib/client/useSourceData";
import { rowsAsObjects,type Row } from "@/lib/types";
import { Card, ErrorLine, download } from "./ui";

function ListName({value,change,names}:{value:string;change:(v:string)=>void;names:string[]}) {
  const id=useId();
  return <label>List name <input list={id} maxLength={100} required value={value} onChange={e=>change(e.target.value)} />
    <datalist id={id}>{names.map(n=><option key={n} value={n}/>)}</datalist></label>;
}

export function SaveTargets({ids}:{ids:string[]}) {
  const [show,setShow]=useState(false), [name,setName]=useState("My targets"), [status,setStatus]=useState("");
  return <>{!show ? <button className="small" disabled={!ids.length} onClick={()=>{setShow(true);setStatus("");}}>Save to observing list</button> :
    <SaveForm ids={ids} name={name} setName={setName} done={s=>{setStatus(s);setShow(false);}} />}
    {status && <span role="status">{status} · <Link href="/lists">Open lists</Link></span>}</>;
}
function SaveForm({ids,name,setName,done}:{ids:string[];name:string;setName:(s:string)=>void;done:(s:string)=>void}) {
  const {lists,error}=useObservingLists();
  const [failure,setFailure]=useState("");
  return <form className="controls" onSubmit={async e=>{e.preventDefault();try {
    await editList(name,old=>mergeTargets(old,ids.map(id=>({id,note:""}))));done("Saved to "+name.trim());
  }catch(err){setFailure((err as Error).message);}}}>
    <ListName value={name} change={setName} names={lists.map(l=>l.name)} /><button>Save {ids.length} target{ids.length===1?"":"s"}</button>
    {(failure||error) && <span role="alert">{failure||error}</span>}</form>;
}

const products={spectra:"Either epoch spectrum",has_epoch_xp:"Epoch BP/RP spectra",has_epoch_rvs:"Epoch RVS spectra",
  radial_velocity:"Catalogue radial velocity",has_epoch_rv:"Epoch velocities",has_epoch_photometry:"Epoch photometry"};
function available(row:Row,key:string) {
  if (key==="spectra") return truthy(row.has_epoch_xp) || truthy(row.has_epoch_rvs);
  if (key==="radial_velocity") return row.radial_velocity!=null;
  return truthy(row[key]);
}

export function ObservingLists() {
  const {lists,error}=useObservingLists();
  const [active,setActive]=useState("My targets"), [message,setMessage]=useState("");
  const name=active.trim(), targets=lists.find(l=>l.name===name)?.targets ?? [];
  async function edit(change:(old:Target[])=>Target[]) {try{await editList(name,change);setMessage("");}catch(e){setMessage((e as Error).message);}}
  async function upload(file?:File) {if (!file) return;try {
    const items=importTargets(await file.text());await editList(name,old=>mergeTargets(old,items));setMessage("Imported "+items.length+" targets.");
  }catch(e){setMessage((e as Error).message);}}
  return <Card title="Saved observing lists"><div className="controls">
    <ListName value={active} change={setActive} names={lists.map(l=>l.name)} />
    {lists.length>0 && <label>Open saved list <select value={lists.some(l=>l.name===name)?name:""} onChange={e=>setActive(e.target.value)}>
      <option value="" disabled>Choose list</option>{lists.map(l=><option key={l.name}>{l.name}</option>)}</select></label>}
    <label>Import CSV <input type="file" accept=".csv,text/csv" disabled={!name} onChange={e=>{void upload(e.target.files?.[0]);e.target.value="";}} /></label>
    {!!targets.length && <button onClick={()=>download("observing-list.csv","source_id,note\n"+targets.map(t=>t.id+',"' + t.note.replaceAll('"','""')+'"').join("\n"))}>Export CSV</button>}</div>
    <p className="note">Lists are saved in this browser. Import a CSV with a source_id column and an optional note column.</p>
    {(error||message) && <p role="status">{error||message}</p>}
    <ListTable key={name} targets={targets} edit={edit} /></Card>;
}

function ListTable({targets,edit}:{targets:Target[];edit:(fn:(old:Target[])=>Target[])=>Promise<void>}) {
  const ids=targets.map(t=>t.id).join(",");
  const [flags,setFlags]=useState<Record<string,Row>>({}), [ready,setReady]=useState(false), [error,setError]=useState("");
  const [attempt,setAttempt]=useState(0), [filters,setFilters]=useState<string[]>([]);
  useEffect(()=>{
    const ctl=new AbortController();
    setReady(false);setFlags({});setError("");
    if (!ids) return;
    const all=ids.split(","), limit=createLimiter(2);
    const batches:Promise<Row[]>[]=[];
    for(let i=0;i<all.length;i+=100) {
      const batch=all.slice(i,i+100).join(",");
      batches.push(limit(async()=>{ctl.signal.throwIfAborted();return rowsAsObjects(await tapQuery({preset:"availability",ids:batch},ctl.signal));}));
    }
    Promise.all(batches).then(groups=>{if(!ctl.signal.aborted){setFlags(Object.fromEntries(groups.flat().map(r=>[String(r.source_id),r])));setReady(true);}},
      e=>{if(!ctl.signal.aborted) setError(e.message);});
    return ()=>ctl.abort();
  },[ids,attempt]);
  if (!targets.length) return <p>This list has no targets yet.</p>;
  const shown=targets.filter(t=>!filters.length || (flags[t.id] && filters.every(k=>available(flags[t.id],k))));
  return <><fieldset className="controls"><legend>Require all selected products</legend>{Object.entries(products).map(([k,v])=><label key={k}>
    <input type="checkbox" checked={filters.includes(k)} onChange={e=>setFilters(e.target.checked?[...filters,k]:filters.filter(f=>f!==k))} />{v}</label>)}</fieldset>
    {error && <ErrorLine error={error} onRetry={()=>setAttempt(a=>a+1)} />}
    {!ready && !error && <p role="status">Checking catalogue availability…</p>}
    <p>{shown.length} of {targets.length} targets</p><div className="table-wrap"><table className="data"><thead><tr><th>Source</th><th>Available products</th><th>Note</th><th></th></tr></thead>
    <tbody>{shown.map(t=><tr key={t.id}><td><Link href={'/source/'+t.id}>{t.id}</Link></td><td>{flags[t.id] ? Object.entries(products).filter(([k])=>k!=="spectra" && available(flags[t.id],k)).map(([,v])=>v).join(", ") || "None listed" : ready?"No catalogue flags":"Unknown"}</td>
      <td><input key={t.note} aria-label={"Note for "+t.id} defaultValue={t.note} onBlur={e=>{const note=e.target.value;if(note!==t.note) void edit(old=>old.map(o=>o.id===t.id?{...o,note}:o));}} /></td>
      <td><button onClick={()=>void edit(old=>old.filter(o=>o.id!==t.id))}>Remove</button></td></tr>)}</tbody></table></div></>;
}
