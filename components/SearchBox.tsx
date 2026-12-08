"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { parseSourceInput } from "@/lib/ids";

export default function SearchBox({ initial = "", autoFocus = false }: { initial?: string; autoFocus?: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState(initial);
  const [err, setErr] = useState<string | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const source = parseSourceInput(value);
    if (!source) {
      setErr("Enter a Gaia DR4 or DR3 source_id (up to 19 digits), e.g. 2014658283977848192");
      return;
    }
    if (source.release === "DR1" || source.release === "DR2") {
      setErr(`Lookup from ${source.release} requires a cross-match to DR3 or DR4.`);
      return;
    }
    setErr(null);
    router.push(source.release === "DR4" ? `/source/${source.id}` : `/search?dr3=${source.id}`);
  }

  return (
    <form onSubmit={submit} style={{ flex: 1, maxWidth: 560 }}>
      <div className="search">
        <input
          aria-label="Gaia DR4 or DR3 source ID"
          placeholder="DR4 source ID or Gaia DR3 …"
          value={value}
          autoFocus={autoFocus}
          onChange={(e) => setValue(e.target.value)}
        />
        <button className="primary" type="submit">
          Explore
        </button>
      </div>
      {err && <div className="status error" style={{ padding: "6px 0 0" }}>{err}</div>}
    </form>
  );
}
