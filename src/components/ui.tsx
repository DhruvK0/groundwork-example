import Link from "next/link";
import { STAGE_LABEL, STAGE_GROUP, type Stage } from "@/lib/lifecycle";

export function Card({ title, actions, children, className = "" }: { title?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-lg border border-stone-200 bg-white ${className}`}>
      {(title || actions) && (
        <header className="flex items-center justify-between gap-2 border-b border-stone-100 px-4 py-2.5">
          <h2 className="text-sm font-semibold text-stone-800">{title}</h2>
          <div className="flex items-center gap-2">{actions}</div>
        </header>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

const GROUP_COLOR = { Sell: "bg-sky-50 text-sky-800 ring-sky-200", Build: "bg-amber-50 text-amber-800 ring-amber-200", Close: "bg-moss-50 text-moss-700 ring-moss-100", Lost: "bg-stone-100 text-stone-600 ring-stone-200" };
export function StageBadge({ stage }: { stage: Stage }) {
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${GROUP_COLOR[STAGE_GROUP[stage]]}`}>{STAGE_LABEL[stage]}</span>;
}

export function Badge({ children, tone = "stone" }: { children: React.ReactNode; tone?: "stone" | "red" | "green" | "amber" }) {
  const c = { stone: "bg-stone-100 text-stone-700", red: "bg-red-50 text-red-700", green: "bg-moss-50 text-moss-700", amber: "bg-amber-50 text-amber-800" }[tone];
  return <span className={`inline-flex rounded px-1.5 py-0.5 text-xs font-medium ${c}`}>{children}</span>;
}

export function PageHeader({ title, subtitle, actions, crumbs }: { title: React.ReactNode; subtitle?: React.ReactNode; actions?: React.ReactNode; crumbs?: { href: string; label: string }[] }) {
  return (
    <div className="mb-5">
      {crumbs && (
        <div className="mb-1 text-xs text-stone-500">
          {crumbs.map((c, i) => (
            <span key={c.href}>{i > 0 && " / "}<Link className="hover:underline" href={c.href}>{c.label}</Link></span>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-stone-900">{title}</h1>
          {subtitle && <div className="mt-0.5 text-sm text-stone-600">{subtitle}</div>}
        </div>
        {actions && <div className="flex gap-2">{actions}</div>}
      </div>
    </div>
  );
}

export function Stat({ label, value, sub, warn }: { label: string; value: React.ReactNode; sub?: React.ReactNode; warn?: boolean }) {
  return (
    <div className={`rounded-lg border bg-white px-4 py-3 ${warn ? "border-red-200" : "border-stone-200"}`}>
      <div className="text-xs font-medium uppercase tracking-wide text-stone-500">{label}</div>
      <div className={`mt-1 text-xl font-semibold tabular-nums ${warn ? "text-red-700" : "text-stone-900"}`}>{value}</div>
      {sub && <div className="text-xs text-stone-500">{sub}</div>}
    </div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="rounded-md border border-dashed border-stone-300 px-4 py-6 text-center text-sm text-stone-500">{children}</div>;
}

export function ErrorBanner({ error }: { error?: string | string[] }) {
  if (!error) return null;
  return <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{String(error)}</div>;
}
