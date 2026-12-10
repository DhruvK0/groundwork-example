export const fmtMoney = (cents: number | null | undefined, opts: { decimals?: boolean } = {}) =>
  cents == null ? "—" : (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: opts.decimals === false ? 0 : 2, maximumFractionDigits: opts.decimals === false ? 0 : 2 });
export const fmtPct = (bps: number | null | undefined) => (bps == null ? "—" : `${(bps / 100).toFixed(1)}%`);
export const fmtQty = (n: number, max = 2) => n.toLocaleString("en-US", { maximumFractionDigits: max });
export const toCents = (dollars: string | number) => Math.round(Number(String(dollars).replace(/[$,\s]/g, "")) * 100);
export const pctToBps = (pct: string | number) => Math.round(Number(pct) * 100);
