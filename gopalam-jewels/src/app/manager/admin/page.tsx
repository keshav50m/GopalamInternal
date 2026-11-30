import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/manager-auth";
import ManagerSettings from "@/components/manager/ManagerSettings";

export default async function ManagerPage() {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/manager/login");
  return <ManagerSettings username={user.username} email={user.email} />;
}
