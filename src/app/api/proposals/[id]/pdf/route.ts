import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { proposalDocument } from "@/lib/sell";

const money = (c: number) => (c / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });

// Signed proposal PDF with a signature certificate page (record retention + association of signature with the record).
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const t = new URL(req.url).searchParams.get("t");
  const p = await prisma.proposal.findUnique({ where: { id }, include: { job: true } });
  if (!p) return new Response("Not found", { status: 404 });
  const user = await getCurrentUser();
  if (!(user && user.orgId === p.job.orgId && user.role !== "GUEST" && user.role !== "CREW") && t !== p.token) return new Response("Not found", { status: 404 });
  const doc = await proposalDocument(prisma, p.id, p.selectedOptionIds);
  const v = doc.clientView;
  const sig = await prisma.signature.findFirst({ where: { entity: "Proposal", entityId: p.id } });
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page = pdf.addPage([612, 792]);
  let y = 750;
  const line = (text: string, o: { size?: number; b?: boolean; indent?: number } = {}) => {
    const size = o.size ?? 10;
    const f = o.b ? bold : font;
    const words = text.replace(/[^\x20-\x7E]/g, "-").split(" ");
    let cur = "";
    const flush = () => { if (y < 60) { page = pdf.addPage([612, 792]); y = 750; } page.drawText(cur, { x: 50 + (o.indent ?? 0), y, size, font: f, color: rgb(0.1, 0.1, 0.1) }); y -= size + 4; cur = ""; };
    for (const w of words) { if (f.widthOfTextAtSize(cur + " " + w, size) > 500 - (o.indent ?? 0)) flush(); cur = cur ? `${cur} ${w}` : w; }
    if (cur) flush();
  };
  line(v.company, { size: 16, b: true }); line(`Proposal #${v.proposal} - ${v.job}`, { size: 12, b: true }); line(`${v.client} - ${v.property}`); y -= 6;
  if (v.intro) { line(v.intro); y -= 6; }
  for (const s of v.scope) { line(`${s.name}${s.option ? " (option)" : ""} - ${money(s.price)}`, { b: true }); for (const it of s.items) line(`- ${it}`, { indent: 12, size: 9 }); y -= 4; }
  line(`Total: ${money(v.totalPrice)}`, { size: 12, b: true }); y -= 4;
  line("Payment schedule", { b: true }); for (const r of v.paymentSchedule) line(`${r.name}: ${r.pct}% - ${money(r.amount)}`, { indent: 12 });
  y -= 6; line("Terms", { b: true }); line(v.terms ?? "", { size: 9 });
  page = pdf.addPage([612, 792]); y = 750;
  line("Signature certificate", { size: 14, b: true });
  if (sig) {
    line(`Signed by: ${sig.signerName}${sig.signerEmail ? ` <${sig.signerEmail}>` : ""}`); line(`Signed at: ${sig.signedAt.toISOString()}`); line(`Method: ${sig.method === "TYPED" ? `typed name "${sig.typedName}"` : "drawn"}`);
    line(`IP address: ${sig.ip ?? "n/a"}`); line(`User agent: ${(sig.userAgent ?? "n/a").slice(0, 120)}`); line(`Document SHA-256: ${sig.docHash}`, { size: 8 });
    line(`Hash of this document's content now: ${doc.hash}`, { size: 8 }); line(doc.hash === sig.docHash ? "Integrity check: content matches what was signed." : "WARNING: content differs from what was signed.", { b: true });
    line(`Consent: ${sig.consentText}`, { size: 9 });
    if (sig.imageData?.startsWith("data:image/png;base64,")) { const png = await pdf.embedPng(Buffer.from(sig.imageData.split(",")[1], "base64")); page.drawImage(png, { x: 50, y: y - 90, width: 300, height: 80 }); }
  } else line("Not signed yet.");
  const bytes = await pdf.save();
  return new Response(new Uint8Array(bytes), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="proposal-${p.number}.pdf"` } });
}
