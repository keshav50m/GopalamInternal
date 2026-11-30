import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { getAuthenticatedUser } from "@/lib/manager-auth";
import ManagerFrame from "@/components/manager/ManagerFrame";
import styles from "./Manager.module.css";

export default async function ManagerPage() {
  if (!await getAuthenticatedUser()) redirect("/manager/login");
  return <ManagerFrame>
    <div className={styles.intro}><span className={styles.eyebrow}>Manager workspace</span><h1>Jewellery manufacturing</h1><p>Select a section to continue</p></div>
    <div className={styles.categories}>
      {[{ name: "Casting Jewellery", slug: "casting", text: "Casting manufacturing", available: false }, { name: "Polki Jewellery", slug: "polki", text: "Polki manufacturing", available: false }, { name: "Gold Jewellery", slug: "gold", text: "Opening balance and stage-by-stage gold weights", available: true }].map(category => <Link href={`/manager/${category.slug}`} key={category.slug} className={`${styles.category} ${category.available ? styles.available : ""}`}>
        <span className={styles.categoryStatus}>{category.available ? "Manufacturing" : "Under construction"}</span>
        <h2>{category.name}</h2><p>{category.text}</p>
        <span className={styles.categoryAction}>{category.available ? "Open gold section" : "View section"}<ArrowRight size={20} aria-hidden="true" /></span>
      </Link>)}
    </div>
  </ManagerFrame>;
}
