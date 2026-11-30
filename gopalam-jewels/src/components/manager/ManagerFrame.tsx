import Link from "next/link";
import ManagerLogout from "@/components/manager/ManagerLogout";
import styles from "@/app/manager/Manager.module.css";

export default function ManagerFrame({ children, section }: { children: React.ReactNode; section?: string }) {
  return <main className={styles.shell}><div className={styles.container}>
    <header className={styles.header}>
      <Link href="/manager" className={styles.brand}>Gopalam Jewels</Link>
      <nav aria-label="Manager navigation" className={styles.nav}>
        {section && <Link href="/manager">Change section</Link>}
        <Link href="/manager/admin">Manager admin</Link>
        <ManagerLogout />
      </nav>
    </header>
    {children}
    <p className={styles.footer}>Gopalam manufacturing{section ? ` · ${section}` : ""}</p>
  </div></main>;
}
