export function PublicShell({ org, children }: { org: string; children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-stone-50">
      <header className="border-b border-stone-200 bg-white"><div className="mx-auto max-w-3xl px-4 py-3 font-semibold text-moss-900">{org}</div></header>
      <main className="mx-auto max-w-3xl px-4 py-6">{children}</main>
      <footer className="mx-auto max-w-3xl px-4 pb-8 text-xs text-stone-400">Secure client link · powered by Groundwork</footer>
    </div>
  );
}
