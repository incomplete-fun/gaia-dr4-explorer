"use client";

import { useEffect, useRef, useState } from "react";

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
  interface Window {
    A?: any;
  }
}

const SCRIPT = "https://aladin.cds.unistra.fr/AladinLite/api/v3/latest/aladin.js";
let loader: Promise<any> | null = null;
function loadAladin(): Promise<any> {
  if (!loader) {
    loader = new Promise((resolve, reject) => {
      if (window.A) return resolve(window.A);
      const s = document.createElement("script");
      s.src = SCRIPT;
      s.charset = "utf-8";
      s.async = true;
      s.onload = () => (window.A ? window.A.init.then(() => resolve(window.A)) : reject(new Error("Aladin failed to load")));
      s.onerror = () => reject(new Error("Could not load Aladin Lite from CDS"));
      document.head.appendChild(s);
    });
  }
  return loader;
}

export const SURVEYS: Array<[string, string]> = [
  ["P/DSS2/color", "DSS2 colour"],
  ["P/PanSTARRS/DR1/color-z-zg-g", "Pan-STARRS DR1"],
  ["P/DESI-Legacy-Surveys/DR10/color", "Legacy Surveys DR10"],
  ["P/2MASS/color", "2MASS"],
  ["P/allWISE/color", "AllWISE"],
  ["P/Mellinger/color", "Mellinger (wide)"],
];

export default function Aladin({
  ra,
  dec,
  label,
  neighbours,
}: {
  ra: number;
  dec: number;
  label: string;
  neighbours?: Array<{ ra: number; dec: number; name: string; g?: number | null }>;
}) {
  const box = useRef<HTMLDivElement>(null);
  const inst = useRef<any>(null);
  const nbCat = useRef<any>(null);
  const [survey, setSurvey] = useState(SURVEYS[0][0]);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    loadAladin()
      .then((A) => {
        if (!alive || !box.current) return;
        box.current.innerHTML = "";
        const al = A.aladin(box.current, {
          survey: SURVEYS[0][0],
          fov: 4 / 60,
          target: `${ra} ${dec}`,
          cooFrame: "ICRS",
          showReticle: false,
          showCooGridControl: true,
          showSimbadPointerControl: true,
          showFullscreenControl: true,
          showLayersControl: true,
          showProjectionControl: false,
          showFrame: true,
        });
        // Hollow ring (5″ radius) so the source itself stays visible
        const ov = A.graphicOverlay({ name: "Target", color: "#00e0b0", lineWidth: 2 });
        al.addOverlay(ov);
        ov.add(A.circle(ra, dec, 5 / 3600));
        void label;
        inst.current = al;
      })
      .catch((e: Error) => setErr(e.message));
    return () => {
      alive = false;
    };
  }, [ra, dec, label]);

  useEffect(() => {
    const al = inst.current;
    if (!al || !window.A) return;
    try {
      (al.setBaseImageLayer ?? al.setImageSurvey).call(al, survey);
    } catch {
      /* ignore */
    }
  }, [survey]);

  useEffect(() => {
    const A = window.A;
    const al = inst.current;
    if (!A || !al || !neighbours?.length) return;
    if (!nbCat.current) {
      nbCat.current = A.catalog({ name: "Gaia DR4 neighbours", sourceSize: 10, color: "#f2a600", shape: "square" });
      al.addCatalog(nbCat.current);
    }
    nbCat.current.removeAll?.();
    nbCat.current.addSources(
      neighbours.map((n) => A.source(n.ra, n.dec, { name: n.name, G: n.g != null ? n.g.toFixed(2) : "" })),
    );
  }, [neighbours]);

  return (
    <div>
      <div className="controls" style={{ marginBottom: 8 }}>
        <label>
          Survey
          <select value={survey} onChange={(e) => setSurvey(e.target.value)}>
            {SURVEYS.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <span>Scroll to zoom · drag to pan · powered by CDS Aladin Lite</span>
      </div>
      {err ? <div className="status error">{err}</div> : <div ref={box} className="sky-viewer" />}
    </div>
  );
}
