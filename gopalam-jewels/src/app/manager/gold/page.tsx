import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/manager-auth";
import ManagerFrame from "@/components/manager/ManagerFrame";
import GoldManufacturing from "@/components/manager/GoldManufacturing";
import { loadGoldWorkspaceOverview } from "@/lib/manager-gold-overview";
import type { GoldWorkspaceOverview } from "@/lib/manager-gold";

export default async function Page({ searchParams }: {
  searchParams: Promise<{ section?: string | string[]; polishPart?: string | string[] }>;
}) {
  if (!await getAuthenticatedUser()) redirect("/manager/login");
  const query = await searchParams;
  const section = query.section === "polish" || query.section === "setting" ? query.section : "filing";
  const polishPart = query.polishPart === "after" ? "after" : "before";
  let data: GoldWorkspaceOverview | null = null;
  let error = "";
  try { data = await loadGoldWorkspaceOverview(); }
  catch { error = "Unable to load gold workspace. Try loading again."; }
  return <ManagerFrame section="Gold Jewellery"><GoldManufacturing key={`${section}:${polishPart}`}
    initialData={data} initialError={error} initialSection={section} initialPolishPart={polishPart}/></ManagerFrame>;
}
