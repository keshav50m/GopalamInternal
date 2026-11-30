import Link from "next/link";
import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/manager-auth";
import ManagerFrame from "@/components/manager/ManagerFrame";
import styles from "@/app/manager/Manager.module.css";
export default async function Page() {
  if (!await getAuthenticatedUser()) redirect("/manager/login");
  return <ManagerFrame section="Casting Jewellery"><div className={styles.intro}><span className={styles.eyebrow}>Under construction</span><h1>Casting Jewellery</h1><p>This manufacturing section is not available yet.</p></div><section className={styles.placeholder}><h2>We’re working on Gold first</h2><p>Account settings remain available in Manager admin.</p><Link href="/manager/gold" className={styles.button}>Open gold manufacturing</Link></section></ManagerFrame>;
}
