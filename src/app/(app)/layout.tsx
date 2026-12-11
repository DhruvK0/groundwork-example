import Link from "next/link";
import { requireUser } from "@/lib/session";
import { signOut } from "../actions";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const internal = user.role !== "GUEST";
  const nav = internal
    ? [
        ...(user.role === "CREW" ? [["/crew", "Today"], ["/schedule", "Schedule"], ["/jobs", "Jobs"]] : [
          ["/", "Dashboard"], ["/pipeline", "Pipeline"], ["/design", "Design"], ["/jobs", "Jobs"], ["/clients", "Clients"],
          ["/schedule", "Schedule"], ["/crew", "Crew today"],
          ["/catalog", "Catalog"], ["/assemblies", "Assemblies"],
          ...(user.role !== "DESIGNER" ? [["/invoices", "Receivables"], ["/reports/wip", "WIP report"]] : []),
          ...(["OWNER", "OFFICE", "SALES"].includes(user.role) ? [["/commissions", "Commissions"]] : []),
          ["/warranty", "Warranty"],
        ]),
        ...(["OWNER", "OFFICE"].includes(user.role) ? [["/integrations/quickbooks", "QuickBooks"], ["/outbox", "Outbox"], ["/audit", "Audit log"], ["/settings", "Team & settings"]] : []),
      ]
    : [["/jobs", "My jobs"]];
  return (
    <div className="flex min-h-screen">
      <aside className="w-52 shrink-0 border-r border-stone-200 bg-moss-900 text-moss-50">
        <div className="px-4 py-4">
          <div className="text-lg font-semibold tracking-tight">Groundwork</div>
          <div className="text-xs text-moss-100/70">{user.org.name}</div>
        </div>
        <nav className="flex flex-col px-2">
          {nav.map(([href, label]) => (
            <Link key={href} href={href} className="rounded px-3 py-1.5 text-sm text-moss-50/90 hover:bg-moss-700">{label}</Link>
          ))}
        </nav>
        <div className="mt-8 border-t border-moss-700 px-4 py-3 text-xs">
          <div className="font-medium">{user.name}</div>
          <div className="text-moss-100/70">{user.title ?? user.role}</div>
          <form action={signOut}><button className="mt-2 underline">Switch user</button></form>
        </div>
      </aside>
      <main className="min-w-0 flex-1 px-6 py-6">{children}</main>
    </div>
  );
}
