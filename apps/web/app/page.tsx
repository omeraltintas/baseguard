import type { ScanResult } from "@baseguard/core";
import demoScan from "../data/demo-scan.json";
import { Dashboard } from "../components/Dashboard";

export default function Page() {
  return <Dashboard initial={demoScan as unknown as ScanResult} />;
}
