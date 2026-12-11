import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { PageHeader, Card, Empty } from "@/components/ui";

export default async function Outbox() {
  const user = await requireUser();
  if (!["OWNER", "OFFICE"].includes(user.role)) redirect("/");
  const msgs = await prisma.outboxMessage.findMany({ where: { orgId: user.orgId }, orderBy: { createdAt: "desc" }, take: 200 });
  return (
    <div>
      <PageHeader title="Outbox" subtitle="Every client email the app would send: proposals, change orders, invoices, reminders. No email provider is connected in this build, so messages are recorded here instead of sent." />
      <Card>
        {msgs.length === 0 ? <Empty>No messages.</Empty> : (
          <table className="tbl">
            <thead><tr><th>When</th><th>To</th><th>Subject</th><th>Body</th></tr></thead>
            <tbody>{msgs.map((m) => <tr key={m.id}><td className="whitespace-nowrap text-xs">{m.createdAt.toLocaleString()}</td><td className="text-xs">{m.to}</td><td>{m.subject}</td><td className="text-xs text-stone-600">{m.body}</td></tr>)}</tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
