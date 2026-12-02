import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/manager-auth";
import ManagerFrame from "@/components/manager/ManagerFrame";
import FilingWorker from "@/components/manager/FilingWorker";

import { FilingPageError, loadFilingWorkerPage } from "@/lib/manager-filing-page";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  if (!await getAuthenticatedUser()) redirect("/manager/login");
  const { id } = await params;
  try {
    const data = await loadFilingWorkerPage(id, "pre-polish", { includeFields: false });
    return <ManagerFrame section="Gold · Polish before setting"><FilingWorker key={id} workerId={id} prePolish initialData={data} /></ManagerFrame>;
  } catch (error) {
    const message = error instanceof FilingPageError ? error.message : "Unable to load worker records.";
    return <ManagerFrame section="Gold · Polish before setting"><FilingWorker key={id} workerId={id} prePolish initialError={message} /></ManagerFrame>;
  }
}
