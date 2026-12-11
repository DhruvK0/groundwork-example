import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { PublicShell } from "@/components/PublicShell";
import { ErrorBanner } from "@/components/ui";
import { webLeadAction } from "../../act/public";

export const dynamic = "force-dynamic";

export default async function LeadForm({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ thanks?: string; error?: string }> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const org = await prisma.organization.findUnique({ where: { slug } });
  if (!org) notFound();
  return (
    <PublicShell org={org.name}>
      {sp.thanks ? <div className="rounded-lg bg-moss-50 p-6"><h1 className="text-xl font-semibold">Thanks! We&apos;ll call you within one business day.</h1></div> : (
        <>
          <h1 className="text-2xl font-semibold">Tell us about your project</h1>
          <p className="mb-4 text-sm text-stone-600">Takes under a minute.</p>
          <ErrorBanner error={sp.error} />
          <form action={webLeadAction} className="grid grid-cols-2 gap-3 rounded-lg border border-stone-200 bg-white p-4">
            <input type="hidden" name="slug" value={slug} />
            <input type="text" name="website" className="hidden" tabIndex={-1} autoComplete="off" />
            <div className="col-span-2"><label className="lbl">Your name</label><input className="inp w-full" name="name" required /></div>
            <div><label className="lbl">Email</label><input className="inp w-full" type="email" name="email" /></div>
            <div><label className="lbl">Phone</label><input className="inp w-full" name="phone" /></div>
            <div className="col-span-2"><label className="lbl">Project address</label><input className="inp w-full" name="street" required /></div>
            <div><label className="lbl">City</label><input className="inp w-full" name="city" /></div>
            <div className="flex gap-2"><div><label className="lbl">State</label><input className="inp w-16" name="state" defaultValue="MN" /></div><div><label className="lbl">ZIP</label><input className="inp w-24" name="zip" /></div></div>
            <div><label className="lbl">Project type</label><select className="inp w-full" name="type">{["Patio", "Retaining wall", "Outdoor kitchen", "Planting", "Full yard", "Driveway", "Irrigation", "Lighting", "Other"].map((t) => <option key={t}>{t}</option>)}</select></div>
            <div><label className="lbl">Budget range</label><select className="inp w-full" name="budget"><option value="">Not sure</option><option value="10000-25000">$10–25K</option><option value="25000-50000">$25–50K</option><option value="50000-100000">$50–100K</option><option value="100000-250000">$100K+</option></select></div>
            <div><label className="lbl">Timing</label><input className="inp w-full" name="timing" placeholder="This spring" /></div>
            <div><label className="lbl">Project name</label><input className="inp w-full" name="project" placeholder="Backyard patio" /></div>
            <div className="col-span-2"><label className="lbl">What would you like?</label><textarea className="inp w-full" name="notes" rows={3} /></div>
            <div className="col-span-2"><button className="btn">Send</button></div>
          </form>
        </>
      )}
    </PublicShell>
  );
}
