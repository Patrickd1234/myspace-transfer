import { useEffect, useState } from "react"
import { SignIn } from "./SignIn.jsx"
import { TransferPage } from "./TransferPage.jsx"
import { supabase, transferApi } from "./lib/supabase.js"

export function App() {
  const [user, setUser] = useState(undefined) // undefined means "not known yet"

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_event, session) => setUser(session?.user ?? null))
    return () => data.subscription.unsubscribe()
  }, [])

  if (user === undefined) return <main><p>Loading…</p></main>
  if (!user) return <main><SignIn signIn={(details) => supabase.auth.signInWithPassword(details)} /></main>

  return (
    <main>
      <header>
        <span>{user.email}</span>
        <button type="button" className="quiet" onClick={() => supabase.auth.signOut()}>Sign out</button>
      </header>
      {/* The key gives each user a fresh page, so nothing is carried from one user to another. */}
      <TransferPage key={user.id} userId={user.id} api={transferApi} />
    </main>
  )
}
