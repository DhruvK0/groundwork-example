"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

type Block = { id: string; jobId: string; crewId: string; start: string; end: string; label: string; sub: string };
type Crew = { id: string; name: string; color: string };

const iso = (d: Date) => d.toISOString().slice(0, 10);
const add = (s: string, n: number) => iso(new Date(Date.parse(s + "T00:00:00Z") + n * 86400000));
const diff = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

export function ScheduleBoard({ crews, blocks, start, days, move, canEdit }: { crews: Crew[]; blocks: Block[]; start: string; days: number; move: (blockId: string, crewId: string, startDate: string) => Promise<void>; canEdit: boolean }) {
  const router = useRouter();
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [local, setLocal] = useState(blocks);
  const [pending, start_] = useTransition();
  const cols = Array.from({ length: days }, (_, i) => add(start, i));
  const today = iso(new Date());

  function drop(crewId: string, day: string) {
    const b = local.find((x) => x.id === drag);
    setDrag(null); setOver(null);
    if (!b || (b.crewId === crewId && b.start === day)) return;
    const len = diff(b.start, b.end);
    setLocal((xs) => xs.map((x) => (x.id === b.id ? { ...x, crewId, start: day, end: add(day, len) } : x)));
    start_(async () => { await move(b.id, crewId, day); router.refresh(); });
  }

  return (
    <div className={`overflow-x-auto rounded-lg border border-stone-200 bg-white ${pending ? "opacity-70" : ""}`}>
      <div className="grid min-w-[900px]" style={{ gridTemplateColumns: `140px repeat(${days}, minmax(56px, 1fr))` }}>
        <div className="border-b border-stone-200 bg-stone-50 px-2 py-1 text-xs font-semibold text-stone-500">Crew</div>
        {cols.map((d) => {
          const dt = new Date(d + "T00:00:00Z");
          const wk = dt.getUTCDay() === 0 || dt.getUTCDay() === 6;
          return <div key={d} className={`border-b border-l border-stone-200 px-1 py-1 text-center text-xs ${d === today ? "bg-moss-50 font-semibold text-moss-700" : wk ? "bg-stone-50 text-stone-400" : "text-stone-600"}`}>{dt.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" })}<br />{dt.toLocaleDateString("en-US", { month: "numeric", day: "numeric", timeZone: "UTC" })}</div>;
        })}
        {crews.map((c) => {
          const mine = local.filter((b) => b.crewId === c.id && b.end >= start && b.start <= cols[cols.length - 1]).sort((a, b) => a.start.localeCompare(b.start));
          // stack overlapping blocks into lanes
          const lanes: Block[][] = [];
          for (const b of mine) { const l = lanes.find((ln) => ln[ln.length - 1].end < b.start); if (l) l.push(b); else lanes.push([b]); }
          const rows = Math.max(1, lanes.length);
          return (
            <div key={c.id} className="contents">
              <div className="flex items-center gap-2 border-b border-stone-200 px-2 text-sm font-medium" style={{ gridRow: `span 1` }}><span className="h-3 w-3 rounded-full" style={{ background: c.color }} />{c.name}</div>
              <div className="relative border-b border-stone-200" style={{ gridColumn: `span ${days}`, height: rows * 44 + 8 }}>
                <div className="absolute inset-0 grid" style={{ gridTemplateColumns: `repeat(${days}, 1fr)` }}>
                  {cols.map((d) => (
                    <div key={d} data-cell={`${c.id}|${d}`} onDragOver={(e) => { if (canEdit) { e.preventDefault(); setOver(`${c.id}|${d}`); } }} onDrop={(e) => { e.preventDefault(); drop(c.id, d); }}
                      className={`border-l border-stone-100 ${over === `${c.id}|${d}` ? "bg-moss-100" : ""}`} />
                  ))}
                </div>
                {lanes.flatMap((ln, li) => ln.map((b) => {
                  const s = Math.max(0, diff(start, b.start));
                  const e = Math.min(days - 1, diff(start, b.end));
                  return (
                    <div key={b.id} draggable={canEdit} data-block={b.id} onDragStart={() => setDrag(b.id)} onDragEnd={() => { setDrag(null); setOver(null); }}
                      title={`${b.label} · ${b.start} → ${b.end}`}
                      className={`absolute truncate rounded px-1.5 py-0.5 text-xs text-white shadow-sm ${canEdit ? "cursor-grab" : ""} ${drag === b.id ? "opacity-50" : ""}`}
                      style={{ left: `calc(${(s / days) * 100}% + 2px)`, width: `calc(${((e - s + 1) / days) * 100}% - 4px)`, top: 4 + li * 44, height: 40, background: c.color, pointerEvents: drag && drag !== b.id ? "none" : undefined }}>
                      <a href={`/jobs/${b.jobId}/build`} className="font-medium hover:underline" draggable={false}>{b.label}</a>
                      <div className="truncate opacity-80">{b.sub}</div>
                    </div>
                  );
                }))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
