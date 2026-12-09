"use client";
import Link from "next/link";
import { useState } from "react";
import { fmt, num } from "@/lib/astro";
import { rowsAsObjects, type Row } from "@/lib/types";
import { useTapResult } from "@/lib/client/useTapResult";
import { epochAstrometry, epochRv } from "@/lib/products";
import { SaveTargets } from "../ObservingLists";
import { Card, Gate } from "../ui";
import { Product } from "./Product";

export function Watchlist() {
  const [cell, setCell] = useState("873"),
    [sig, setSig] = useState("3"),
    [query, setQuery] = useState<{ cell: string; sig: number } | null>(null);
  const { result, retry } = useTapResult(query ? "preset=bh-trends&cell=" + query.cell : null);
  return (
    <Card
      title="Long-period watchlist"
      hint="Find significant sky accelerations and radial-velocity trends without a complete published two-body or multiple orbit."
    >
      <form
        className="controls"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery({ cell, sig: Number(sig) });
        }}
      >
        <label>
          Nested sky cell{" "}
          <input
            type="number"
            min="0"
            max="3071"
            required
            value={cell}
            onChange={(e) => setCell(e.target.value)}
          />
        </label>
        <label>
          Minimum significance (both trends){" "}
          <input type="number" required min="0" step="any" value={sig} onChange={(e) => setSig(e.target.value)} />
        </label>
        <button>Find accelerating stars</button>
      </form>
      {query && (
        <Gate st={result} onRetry={retry} label="Spectroscopic trends">
          {(t) => {
            const eligible = rowsAsObjects(t).filter((r) => {
              const slope = num(r.first_derivative_velocity),
                err = num(r.first_derivative_velocity_error);
              return slope !== null && err !== null && err > 0 && Math.abs(slope) / err >= query.sig;
            });
            const groups = [];
            for (let i = 0; i < eligible.length; i += 80) groups.push(eligible.slice(i, i + 80));
            return (
              <>
                <p>{eligible.length} significant velocity trends in this cell.</p>
                {groups.map((g, i) => (
                  <Matched key={query.cell + ":" + i + ":" + query.sig} group={g} sig={query.sig} />
                ))}
              </>
            );
          }}
        </Gate>
      )}
    </Card>
  );
}
function Matched({ group, sig }: { group: Row[]; sig: number }) {
  const ids = group.map((r) => r.source_id).join(","),
    accel = useTapResult("preset=bh-accel&ids=" + ids),
    complete = useTapResult("preset=bh-complete&ids=" + ids);
  const [open, setOpen] = useState("");
  return (
    <Gate st={accel.result} onRetry={accel.retry} label="Sky accelerations">
      {(a) => (
        <Gate st={complete.result} onRetry={complete.retry} label="Checking complete orbits">
          {(o) => {
            const done = new Set(rowsAsObjects(o).map((r) => r.source_id));
            const remain = rowsAsObjects(a).filter((r) => {
              const significance = num(r.significance);
              return significance !== null && significance >= sig && !done.has(r.source_id);
            });
            return (
              <>
                <p>{remain.length} matching acceleration solutions in this batch.</p>
                {remain.map((r, i) => {
                  const id = String(r.source_id),
                    s = group.find((s) => s.source_id === id)!;
                  return (
                    <section key={id + i}>
                      <h3>
                        <Link href={"/source/" + id + "#binary"}>{id}</Link>
                      </h3>
                      <p>
                        Sky acceleration east {fmt(r.acceleration_ra)}, north {fmt(r.acceleration_dec)} mas/yr² ·
                        RV slope {fmt(Number(s.first_derivative_velocity) * 365.25)} km/s/yr · polynomial degree{" "}
                        {String(s.degree_of_trend)}.
                      </p>
                      <div className="controls">
                        <button onClick={() => setOpen(open === id ? "" : id)}>Measured time span</button>
                        <SaveTargets ids={[id]} />
                      </div>
                      {open === id && (
                        <>
                          <Product id={id} type="EPOCH_ASTROMETRY">
                            {(dl) => (
                              <Span
                                t={(epochAstrometry(dl)?.obs ?? []).filter((o) => o.used).map((o) => o.t)}
                                label="Astrometry"
                              />
                            )}
                          </Product>
                          <Product id={id} type="EPOCH_PARAMETERS_RVS_SINGLE">
                            {(dl) => {
                              const rv = epochRv(dl);
                              return (
                                <Span t={rv?.t.filter((_, i) => !rv.outlier[i]) ?? []} label="Radial velocities" />
                              );
                            }}
                          </Product>
                        </>
                      )}
                    </section>
                  );
                })}
              </>
            );
          }}
        </Gate>
      )}
    </Gate>
  );
}
function Span({ t, label }: { t: number[]; label: string }) {
  return (
    <p>
      {label} ·{" "}
      {t.length
        ? fmt((Math.max(...t) - Math.min(...t)) / 365.25, 4) + " years of measured coverage"
        : "no usable epochs"}
    </p>
  );
}
