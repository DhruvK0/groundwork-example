import { prisma } from "@/lib/db";
import { signIn } from "../actions";

export const dynamic = "force-dynamic";

export default async function Login() {
  const users = await prisma.user.findMany({ where: { active: true }, orderBy: [{ role: "asc" }, { name: "asc" }], include: { org: true } });
  return (
    <main className="mx-auto max-w-xl px-4 py-16">
      <div className="mb-6">
        <div className="text-2xl font-semibold text-moss-900">Groundwork</div>
        <p className="mt-1 text-sm text-stone-600">Demo sign-in. Pick a person to see the app through their role. Real authentication replaces this page later.</p>
      </div>
      <div className="divide-y divide-stone-100 rounded-lg border border-stone-200 bg-white">
        {users.map((u) => (
          <form key={u.id} action={signIn} className="flex items-center justify-between px-4 py-2.5">
            <input type="hidden" name="userId" value={u.id} />
            <div>
              <div className="text-sm font-medium">{u.name}</div>
              <div className="text-xs text-stone-500">{u.title} · {u.role.toLowerCase()}</div>
            </div>
            <button className="btn-ghost">Sign in</button>
          </form>
        ))}
      </div>
    </main>
  );
}
