"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { parseSearch } from "@/lib/search";

export default function SearchBox({ initial = "", autoFocus = false }: { initial?: string; autoFocus?: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState(initial);
  const [err, setErr] = useState<string | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      const target = parseSearch(value);
      setErr(null);
      if (target.kind === "dr4") router.push(`/source/${target.id}`);
      else if (target.kind === "dr3") router.push(`/search?dr3=${target.id}`);
      else router.push(`/search?q=${encodeURIComponent(value.trim())}`);
    } catch (error) {
      setErr((error as Error).message);
    }
  }

  return (
    <form onSubmit={submit} style={{ flex: 1, maxWidth: 560 }}>
      <div className="search">
        <input
          aria-label="Source ID, object name or sky coordinates"
          placeholder="Gaia ID, object name or RA, Dec"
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
