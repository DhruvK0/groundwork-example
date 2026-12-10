import { createClientAction } from "../../../actions";
import { Card, PageHeader } from "@/components/ui";

export default function NewClient() {
  return (
    <div className="max-w-2xl">
      <PageHeader title="New client" crumbs={[{ href: "/clients", label: "Clients" }]} />
      <Card>
        <form action={createClientAction} className="grid grid-cols-2 gap-4">
          <div className="col-span-2"><label className="lbl">Name</label><input className="inp w-full" name="name" required placeholder="Hannah & Mark Doyle" /></div>
          <div><label className="lbl">Email</label><input className="inp w-full" name="email" type="email" /></div>
          <div><label className="lbl">Phone</label><input className="inp w-full" name="phone" /></div>
          <div className="col-span-2 mt-2 text-sm font-semibold">First property</div>
          <div className="col-span-2"><label className="lbl">Street</label><input className="inp w-full" name="street" required /></div>
          <div><label className="lbl">City</label><input className="inp w-full" name="city" required /></div>
          <div className="flex gap-2"><div><label className="lbl">State</label><input className="inp w-16" name="state" defaultValue="MN" /></div><div><label className="lbl">ZIP</label><input className="inp w-24" name="zip" /></div></div>
          <div><label className="lbl">Label</label><input className="inp w-full" name="label" defaultValue="Home" /></div>
          <div className="col-span-2"><label className="lbl">Notes</label><textarea className="inp w-full" name="notes" rows={2} /></div>
          <div className="col-span-2"><button className="btn">Create client</button></div>
        </form>
      </Card>
    </div>
  );
}
