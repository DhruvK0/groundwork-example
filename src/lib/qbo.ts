// QuickBooks Online sync. LIVE mode calls the QBO v3 API when the org has OAuth tokens and
// QBO_CLIENT_ID/QBO_CLIENT_SECRET are set; otherwise SIMULATED mode records exactly what would be sent.
// QBO stays the general ledger; we keep the QBO id of every record we push.
import { Prisma, type PrismaClient } from "@prisma/client";

type Db = PrismaClient | Prisma.TransactionClient;
const BASE = process.env.QBO_ENV === "production" ? "https://quickbooks.api.intuit.com" : "https://sandbox-quickbooks.api.intuit.com";
const MINOR = "75";

type Org = { id: string; qboRealmId: string | null; qboAccessToken: string | null; qboRefreshToken: string | null; qboTokenExpiresAt: Date | null; qboItemMap: Prisma.JsonValue };
export const qboMode = (org: Org) => (org.qboRealmId && org.qboRefreshToken && process.env.QBO_CLIENT_ID && process.env.QBO_CLIENT_SECRET ? "LIVE" : "SIMULATED");

async function token(db: Db, org: Org) {
  if (org.qboAccessToken && org.qboTokenExpiresAt && +org.qboTokenExpiresAt > Date.now() + 60000) return org.qboAccessToken;
  const res = await fetch("https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer", {
    method: "POST",
    headers: { Authorization: "Basic " + Buffer.from(`${process.env.QBO_CLIENT_ID}:${process.env.QBO_CLIENT_SECRET}`).toString("base64"), "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: org.qboRefreshToken! }),
  });
  if (!res.ok) throw new Error(`QBO token refresh failed: ${res.status}`);
  const j = (await res.json()) as { access_token: string; refresh_token: string; expires_in: number };
  await db.organization.update({ where: { id: org.id }, data: { qboAccessToken: j.access_token, qboRefreshToken: j.refresh_token, qboTokenExpiresAt: new Date(Date.now() + j.expires_in * 1000) } });
  return j.access_token;
}

async function api(db: Db, org: Org, method: "GET" | "POST", path: string, body?: unknown) {
  const t = await token(db, org);
  const res = await fetch(`${BASE}/v3/company/${org.qboRealmId}/${path}${path.includes("?") ? "&" : "?"}minorversion=${MINOR}`, {
    method, headers: { Authorization: `Bearer ${t}`, Accept: "application/json", "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined,
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`QBO ${method} ${path}: ${res.status} ${JSON.stringify(j).slice(0, 300)}`);
  return j as Record<string, { Id: string } & Record<string, unknown>>;
}

async function record(db: Db, orgId: string, entity: string, entityId: string, mode: string, payload: unknown, externalId: string | null, error: string | null, direction = "PUSH") {
  return db.integrationSync.upsert({
    where: { provider_entity_entityId: { provider: "QBO", entity, entityId } },
    create: { orgId, entity, entityId, mode, payload: payload as Prisma.InputJsonValue, externalId, error, status: error ? "ERROR" : "OK", direction },
    update: { mode, payload: payload as Prisma.InputJsonValue, externalId: externalId ?? undefined, error, status: error ? "ERROR" : "OK", syncedAt: new Date() },
  });
}

async function existing(db: Db, entity: string, entityId: string) {
  return db.integrationSync.findUnique({ where: { provider_entity_entityId: { provider: "QBO", entity, entityId } } });
}

async function push(db: Db, org: Org, entity: string, entityId: string, qboEntity: string, payload: Record<string, unknown>) {
  const mode = qboMode(org);
  const prev = await existing(db, entity, entityId);
  if (prev?.status === "OK" && prev.externalId) return prev.externalId;
  if (mode === "SIMULATED") {
    const n = await db.integrationSync.count({ where: { orgId: org.id, entity } });
    const id = `SIM-${qboEntity}-${n + 1}`;
    await record(db, org.id, entity, entityId, mode, payload, id, null);
    return id;
  }
  try {
    const res = await api(db, org, "POST", qboEntity.toLowerCase(), payload);
    const id = res[qboEntity].Id;
    await record(db, org.id, entity, entityId, mode, payload, id, null);
    return id;
  } catch (e) {
    await record(db, org.id, entity, entityId, mode, payload, null, (e as Error).message);
    throw e;
  }
}

const dollars = (c: number) => Math.round(c) / 100;
const itemRef = (org: Org, type: string) => ({ value: ((org.qboItemMap ?? {}) as Record<string, string>)[type] ?? "1" });

export async function syncCustomer(db: Db, orgId: string, clientId: string) {
  const org = await db.organization.findUniqueOrThrow({ where: { id: orgId } });
  const c = await db.client.findUniqueOrThrow({ where: { id: clientId }, include: { properties: { take: 1 } } });
  const p = c.properties[0];
  return push(db, org, "Customer", c.id, "Customer", {
    DisplayName: `${c.name} (${c.id.slice(-4)})`, PrimaryEmailAddr: c.email ? { Address: c.email } : undefined, PrimaryPhone: c.phone ? { FreeFormNumber: c.phone } : undefined,
    BillAddr: p ? { Line1: p.street, City: p.city, CountrySubDivisionCode: p.state, PostalCode: p.zip } : undefined,
  });
}

export async function syncInvoice(db: Db, orgId: string, invoiceId: string) {
  const org = await db.organization.findUniqueOrThrow({ where: { id: orgId } });
  const inv = await db.invoice.findUniqueOrThrow({ where: { id: invoiceId }, include: { lines: { orderBy: { sort: "asc" } }, job: true } });
  if (inv.status === "DRAFT") return null;
  const customerId = await syncCustomer(db, orgId, inv.job.clientId);
  const lines = inv.lines.map((l) => ({ Amount: dollars(l.amountCents), Description: l.description, DetailType: "SalesItemLineDetail", SalesItemLineDetail: { ItemRef: itemRef(org, "CONTRACT") } }));
  if (inv.retainageHeldCents) lines.push({ Amount: -dollars(inv.retainageHeldCents), Description: "Retainage held", DetailType: "SalesItemLineDetail", SalesItemLineDetail: { ItemRef: itemRef(org, "RETAINAGE") } });
  if (inv.retainageReleasedCents) lines.push({ Amount: dollars(inv.retainageReleasedCents), Description: "Retainage released", DetailType: "SalesItemLineDetail", SalesItemLineDetail: { ItemRef: itemRef(org, "RETAINAGE") } });
  return push(db, org, "Invoice", inv.id, "Invoice", {
    DocNumber: String(inv.number), CustomerRef: { value: customerId }, TxnDate: inv.issuedAt?.toISOString().slice(0, 10), DueDate: inv.dueAt?.toISOString().slice(0, 10),
    PrivateNote: `Groundwork job #${inv.job.number} ${inv.job.name}`, Line: lines,
  });
}

export async function syncPayment(db: Db, orgId: string, paymentId: string) {
  const org = await db.organization.findUniqueOrThrow({ where: { id: orgId } });
  const pay = await db.payment.findUniqueOrThrow({ where: { id: paymentId }, include: { invoice: { include: { job: true } } } });
  const invId = await syncInvoice(db, orgId, pay.invoiceId);
  const customerId = await syncCustomer(db, orgId, pay.invoice.job.clientId);
  return push(db, org, "Payment", pay.id, "Payment", {
    CustomerRef: { value: customerId }, TotalAmt: dollars(pay.amountCents), TxnDate: pay.receivedAt.toISOString().slice(0, 10), PaymentRefNum: pay.reference ?? undefined,
    Line: [{ Amount: dollars(pay.amountCents), LinkedTxn: [{ TxnId: invId, TxnType: "Invoice" }] }],
  });
}

export async function syncVendor(db: Db, orgId: string, vendorId: string) {
  const org = await db.organization.findUniqueOrThrow({ where: { id: orgId } });
  const v = await db.vendor.findUniqueOrThrow({ where: { id: vendorId } });
  return push(db, org, "Vendor", v.id, "Vendor", { DisplayName: v.name, PrimaryEmailAddr: v.email ? { Address: v.email } : undefined });
}

/** Material receipts and sub costs go to QBO as vendor bills, tagged with the job. */
export async function syncBill(db: Db, orgId: string, costEntryId: string) {
  const org = await db.organization.findUniqueOrThrow({ where: { id: orgId } });
  const ce = await db.costEntry.findUniqueOrThrow({ where: { id: costEntryId }, include: { job: true } });
  if (!ce.vendorId) return null;
  const vendorId = await syncVendor(db, orgId, ce.vendorId);
  return push(db, org, "Bill", ce.id, "Bill", {
    VendorRef: { value: vendorId }, TxnDate: ce.date.toISOString().slice(0, 10), PrivateNote: `Job #${ce.job.number}`,
    Line: [{ Amount: dollars(ce.amountCents), Description: ce.description, DetailType: "AccountBasedExpenseLineDetail", AccountBasedExpenseLineDetail: { AccountRef: itemRef(org, `ACCT_${ce.type}`) } }],
  });
}

/** Pull payments entered directly in QBO (LIVE only) and apply them to matching invoices. */
export async function pullPayments(db: PrismaClient, orgId: string, since: Date) {
  const org = await db.organization.findUniqueOrThrow({ where: { id: orgId } });
  if (qboMode(org) !== "LIVE") return { mode: "SIMULATED", applied: 0 };
  const q = encodeURIComponent(`select * from Payment where MetaData.LastUpdatedTime > '${since.toISOString()}'`);
  const res = (await api(db, org, "GET", `query?query=${q}`)) as unknown as { QueryResponse: { Payment?: { Id: string; TotalAmt: number; TxnDate: string; Line: { Amount: number; LinkedTxn: { TxnId: string; TxnType: string }[] }[] }[] } };
  let applied = 0;
  for (const p of res.QueryResponse.Payment ?? []) {
    if (await db.integrationSync.findFirst({ where: { entity: "Payment", externalId: p.Id } })) continue;
    for (const l of p.Line) for (const t of l.LinkedTxn.filter((x) => x.TxnType === "Invoice")) {
      const map = await db.integrationSync.findFirst({ where: { entity: "Invoice", externalId: t.TxnId } });
      if (!map) continue;
      const pay = await db.payment.create({ data: { invoiceId: map.entityId, amountCents: Math.round(l.Amount * 100), method: "OTHER", reference: `QBO ${p.Id}`, receivedAt: new Date(p.TxnDate) } });
      await record(db, orgId, "Payment", pay.id, "LIVE", p, p.Id, null, "PULL");
      applied++;
    }
  }
  return { mode: "LIVE", applied };
}

/** Sync without letting an integration failure block the business action; failure is recorded on the sync log. */
export async function syncSafe(fn: () => Promise<unknown>) {
  try { await fn(); } catch { /* recorded in IntegrationSync */ }
}
