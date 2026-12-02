import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/manager-auth";
import ManagerFrame from "@/components/manager/ManagerFrame";
import FilingWorker from "@/components/manager/FilingWorker";
import { loadPostPolishPage } from "@/lib/manager-post-polish-page";
import type { FilingWorkerData } from "@/lib/manager-filing";

export default async function Page({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ card?: string | string[] }>;
}) {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/manager/login");
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const url = new URL("http://manager.local/post-polish");
  if (typeof query.card === "string") url.searchParams.set("card", query.card);
  let data: FilingWorkerData | undefined;
  let error = "";
  try { data = await loadPostPolishPage(id, user._id!.toHexString(), new Request(url)); }
  catch { error = "Unable to load job cards. Try loading again."; }
  return <ManagerFrame section="Gold · Polish after setting"><FilingWorker key={`${id}:${typeof query.card === "string" ? query.card : ""}`}
    workerId={id} cardId={typeof query.card === "string" ? query.card : undefined} afterPolish initialData={data} initialError={error}/></ManagerFrame>;
}
