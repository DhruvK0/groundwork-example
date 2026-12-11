"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export function JobTabs({ base, tabs }: { base: string; tabs: [string, string][] }) {
  const path = usePathname();
  return (
    <div className="mb-4 flex flex-wrap gap-1 border-b border-stone-200 text-sm">
      {tabs.map(([suffix, label]) => {
        const href = base + suffix;
        const active = suffix ? path.startsWith(href) : path === base;
        return <Link key={href} href={href} className={`-mb-px border-b-2 px-3 py-1.5 ${active ? "border-moss-600 font-medium text-moss-900" : "border-transparent text-stone-500 hover:text-stone-800"}`}>{label}</Link>;
      })}
    </div>
  );
}
