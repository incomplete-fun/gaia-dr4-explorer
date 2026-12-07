"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { normaliseSourceInput } from "@/lib/ids";

export default function SearchBox({ initial = "", autoFocus = false }: { initial?: string; autoFocus?: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState(initial);
  const [err, setErr] = useState<string | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const id = normaliseSourceInput(value);
    if (!id) {
      setErr("Enter a Gaia DR4 source_id (up to 19 digits), e.g. 2014658283977848192");
      return;
    }
    setErr(null);
    router.push(`/source/${id}`);
  }

  return (
    <form onSubmit={submit} style={{ flex: 1, maxWidth: 560 }}>
      <div className="search">
        <input
          aria-label="Gaia DR4 source_id"
          placeholder="Gaia DR4 source_id, e.g. 2014658283977848192"
          value={value}
          autoFocus={autoFocus}
          inputMode="numeric"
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
