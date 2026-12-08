"use client";
import { useEffect,useState } from "react";
import type { ObservingList,Target } from "../observing-lists";

function database():Promise<IDBDatabase> {
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open("gaia-observing-lists",1);
    req.onupgradeneeded=()=>req.result.createObjectStore("lists",{keyPath:"name"});
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  });
}

export async function editList(name:string, change:(targets:Target[])=>Target[]) {
  name=name.trim();
  if (!name || name.length>100) throw new Error("Choose a list name of up to 100 characters.");
  const db=await database();
  try {
    await new Promise<void>((resolve,reject)=>{
      const tx=db.transaction("lists","readwrite"), store=tx.objectStore("lists");
      const req=store.get(name);
      req.onsuccess=()=>{
        try {store.put({name,targets:change(req.result?.targets ?? [])});}
        catch(e) {tx.abort();reject(e);}
      };
      tx.oncomplete=()=>resolve(); tx.onabort=()=>reject(tx.error ?? new Error("List change cancelled."));
    });
  } finally {db.close();}
  window.dispatchEvent(new Event("observing-lists"));
  if (typeof BroadcastChannel!=="undefined") {const channel=new BroadcastChannel("observing-lists");channel.postMessage(name);channel.close();}
}

export function useObservingLists() {
  const [lists,setLists]=useState<ObservingList[]>([]), [error,setError]=useState("");
  useEffect(()=>{
    let version=0,active=true;
    async function read() {
      const revision=++version;
      try {
        const db=await database();
        const req=db.transaction("lists").objectStore("lists").getAll();
        req.onsuccess=()=>{db.close();if(active && revision===version){setLists(req.result);setError("");}};
        req.onerror=()=>{db.close();if(active) setError(req.error?.message ?? "Could not read observing lists.");};
      } catch(e) {if(active) setError((e as Error).message);}
    }
    const channel=typeof BroadcastChannel!=="undefined" ? new BroadcastChannel("observing-lists") : null;
    if(channel) channel.onmessage=read;
    window.addEventListener("observing-lists",read);read();
    return ()=>{active=false;channel?.close();window.removeEventListener("observing-lists",read);};
  },[]);
  return {lists,error};
}
