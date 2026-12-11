"use client";
import { useRef, useState, useEffect } from "react";

/** Typed or drawn signature + ESIGN consent. Renders inputs: method, typedName, imageData, consent, signerName, signerEmail. */
export function SignaturePad({ consentText, defaultName, defaultEmail }: { consentText: string; defaultName?: string; defaultEmail?: string }) {
  const [method, setMethod] = useState<"TYPED" | "DRAWN">("TYPED");
  const [img, setImg] = useState("");
  const [typed, setTyped] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  useEffect(() => {
    const c = canvas.current; if (!c) return;
    const ctx = c.getContext("2d")!; ctx.lineWidth = 2.2; ctx.lineCap = "round"; ctx.strokeStyle = "#111";
  }, [method]);
  const pos = (e: React.PointerEvent<HTMLCanvasElement>) => { const r = e.currentTarget.getBoundingClientRect(); return [((e.clientX - r.left) * e.currentTarget.width) / r.width, ((e.clientY - r.top) * e.currentTarget.height) / r.height]; };
  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <div><label className="lbl">Full name</label><input className="inp w-full" name="signerName" defaultValue={defaultName} required /></div>
        <div><label className="lbl">Email</label><input className="inp w-full" name="signerEmail" type="email" defaultValue={defaultEmail} /></div>
      </div>
      <input type="hidden" name="method" value={method} />
      <div className="flex gap-2 text-sm">
        <button type="button" onClick={() => setMethod("TYPED")} className={method === "TYPED" ? "btn" : "btn-ghost"}>Type signature</button>
        <button type="button" onClick={() => setMethod("DRAWN")} className={method === "DRAWN" ? "btn" : "btn-ghost"}>Draw signature</button>
      </div>
      {method === "TYPED" ? (
        <div>
          <input className="inp w-full" name="typedName" placeholder="Type your name" value={typed} onChange={(e) => setTyped(e.target.value)} />
          {typed && <div className="mt-2 border-b border-stone-400 pb-1 font-serif text-3xl italic text-stone-800">{typed}</div>}
        </div>
      ) : (
        <div>
          <canvas ref={canvas} width={600} height={160} className="w-full touch-none rounded border border-stone-300 bg-white"
            onPointerDown={(e) => { drawing.current = true; const [x, y] = pos(e); const c = e.currentTarget.getContext("2d")!; c.beginPath(); c.moveTo(x, y); }}
            onPointerMove={(e) => { if (!drawing.current) return; const [x, y] = pos(e); const c = e.currentTarget.getContext("2d")!; c.lineTo(x, y); c.stroke(); }}
            onPointerUp={(e) => { drawing.current = false; setImg(e.currentTarget.toDataURL("image/png")); }} />
          <input type="hidden" name="imageData" value={img} />
          <button type="button" className="text-xs underline" onClick={() => { const c = canvas.current!; c.getContext("2d")!.clearRect(0, 0, c.width, c.height); setImg(""); }}>clear</button>
        </div>
      )}
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="consent" required className="mt-1" /><span>{consentText}</span></label>
    </div>
  );
}
