import { Suspense } from "react";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/LoginForm";
import { clerkEnabled } from "@/lib/roles";

/** Connexion du mode démo. Avec Clerk, /sign-in prend le relais. */
export default function LoginPage() {
  if (clerkEnabled) redirect("/sign-in");
  return (
    <main className="flex min-h-screen items-center justify-center bg-navy-950 px-4">
      <div className="w-full max-w-md">
        <div className="mb-8 text-center">
          <div className="mb-3 inline-flex h-12 w-12 items-center justify-center rounded-xl bg-navy-700 text-xl font-bold text-white">
            S
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-white">Statys</h1>
          <p className="mt-1 text-sm text-navy-300">
            Analyse statistique pour établissements bancaires
          </p>
        </div>
        <div className="card p-8">
          <Suspense>
            <LoginForm />
          </Suspense>
        </div>
        <p className="mt-6 text-center text-xs text-navy-400">
          Vos données ne sont jamais stockées : elles restent dans votre navigateur le temps de la
          session.
        </p>
      </div>
    </main>
  );
}
