import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/manager-auth";
import ManagerFrame from "@/components/manager/ManagerFrame";
import GoldManufacturing from "@/components/manager/GoldManufacturing";
export default async function Page() {
  if (!await getAuthenticatedUser()) redirect("/manager/login");
  return <ManagerFrame section="Gold Jewellery"><GoldManufacturing /></ManagerFrame>;
}
