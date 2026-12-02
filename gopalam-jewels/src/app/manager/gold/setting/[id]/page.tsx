import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/manager-auth";
import ManagerFrame from "@/components/manager/ManagerFrame";
import SettingWorker from "@/components/manager/SettingWorker";
import { loadSettingPage, SettingPageError, type SettingWorkerData } from "@/lib/manager-setting-page";

export default async function Page({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ card?: string | string[] }>;
}) {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/login");
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const cardId = Array.isArray(query.card) ? query.card[0] : query.card;
  const cardQuery = new URLSearchParams();
  if (cardId) cardQuery.set("card", cardId);

  let data: SettingWorkerData | undefined;
  let error = "";
  try {
    data = await loadSettingPage(id, user._id!.toHexString(), cardQuery);
  } catch (cause) {
    error = cause instanceof SettingPageError ? cause.message : "Unable to load setting job cards.";
  }

  return <ManagerFrame section="Gold · Setting">
    <SettingWorker key={`${id}:${cardId ?? ""}`} workerId={id} cardId={cardId} initialData={data} initialError={error}/>
  </ManagerFrame>;
}
