import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/manager-auth";
import ManagerFrame from "@/components/manager/ManagerFrame";
import SettingWorker from "@/components/manager/SettingWorker";
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  if (!await getAuthenticatedUser()) redirect("/login");
  const { id } = await params;
  return <ManagerFrame section="Gold · Setting"><SettingWorker key={id} workerId={id}/></ManagerFrame>;
}
