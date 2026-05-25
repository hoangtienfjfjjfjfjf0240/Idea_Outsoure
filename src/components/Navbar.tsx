"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { StatusPill } from "@/components/StatusPill";

export function Navbar() {
  const pathname = usePathname();
  const links = [
    { href: "/", label: "Drive batch" },
    { href: "/checklist", label: "Checklist QC" },
    { href: "/jobs", label: "Tiến trình" }
  ];

  return (
    <header className="topbar">
      <Link className="brand" href="/">
        QC Resize
      </Link>
      <nav className="nav">
        {links.map((link) => {
          const isProjectChecklist = link.href === "/checklist" && pathname?.startsWith("/projects/");
          const isActive = pathname === link.href || isProjectChecklist || (link.href !== "/" && pathname?.startsWith(link.href));
          return (
            <Link key={link.href} href={link.href} className={isActive ? "active" : ""}>
              {link.label}
            </Link>
          );
        })}
      </nav>
      <div className="nav-account">
        <StatusPill value="enabled" />
        <span className="muted">Trực tiếp, không cần đăng nhập</span>
      </div>
    </header>
  );
}
