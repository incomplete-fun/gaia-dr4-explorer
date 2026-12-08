import Link from "next/link";
import { ObservingLists } from "@/components/ObservingLists";
export default function ListsPage() {
  return <><header className="topbar"><Link className="brand" href="/">Gaia DR4 <span>Explorer</span></Link></header>
    <main className="page"><h1>Observing lists</h1><ObservingLists /></main></>;
}
