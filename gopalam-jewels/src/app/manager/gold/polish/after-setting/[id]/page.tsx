import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/manager-auth";
import ManagerFrame from "@/components/manager/ManagerFrame";
import FilingWorker from "@/components/manager/FilingWorker";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  if (!await getAuthenticatedUser()) redirect("/manager/login");
  const { id } = await params;
  return <ManagerFrame section="Gold · Polish after setting"><FilingWorker key={id} workerId={id} afterPolish /></ManagerFrame>;
}
