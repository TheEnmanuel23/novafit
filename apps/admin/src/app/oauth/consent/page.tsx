import { redirect } from 'next/navigation'
import { createServerClient } from '@novafit/supabase/src/server'
import { decideAuthorizationAction } from './actions'

const SCOPE_LABELS: Record<string, string> = {
  openid: 'Verificar tu identidad',
  email: 'Ver tu correo electrónico',
  profile: 'Ver tu nombre y perfil',
  phone: 'Ver tu teléfono',
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-gradient-radial flex flex-col justify-center items-center p-4">
      <div className="w-full max-w-md glass-strong p-8 rounded-3xl border border-white/10 flex flex-col gap-5">
        {children}
      </div>
    </div>
  )
}

export default async function OAuthConsentPage({
  searchParams,
}: {
  searchParams: Promise<{ authorization_id?: string; error?: string }>
}) {
  const { authorization_id: authorizationId, error } = await searchParams

  if (!authorizationId) {
    return (
      <Shell>
        <h1 className="text-xl font-bold">Solicitud no válida</h1>
        <p className="text-sm text-muted-foreground">
          Falta el identificador de autorización. Vuelve a iniciar la conexión desde la aplicación que la solicitó.
        </p>
      </Shell>
    )
  }

  const supabase = await createServerClient()
  const { data: userData } = await supabase.auth.getUser()
  if (!userData.user) {
    redirect(`/login?next=${encodeURIComponent(`/oauth/consent?authorization_id=${authorizationId}`)}`)
  }

  const { data, error: detailsError } = await supabase.auth.oauth.getAuthorizationDetails(authorizationId)

  if (detailsError || !data) {
    return (
      <Shell>
        <h1 className="text-xl font-bold">No se pudo cargar la solicitud</h1>
        <p className="text-sm text-muted-foreground">
          La solicitud expiró o ya fue procesada. Vuelve a iniciar la conexión desde la aplicación.
        </p>
      </Shell>
    )
  }

  // Already consented to these scopes: Supabase hands back the redirect straight away.
  if (!('authorization_id' in data)) redirect(data.redirect_url)

  const scopes = data.scope.split(/\s+/).filter(Boolean)
  let redirectHost = data.redirect_uri
  try {
    redirectHost = new URL(data.redirect_uri).host
  } catch {
    // keep the raw value
  }

  return (
    <Shell>
      <div>
        <p className="text-[11px] uppercase tracking-widest font-bold text-accent">Autorizar acceso</p>
        <h1 className="text-2xl font-black mt-1">{data.client.name}</h1>
        <p className="text-sm text-muted-foreground mt-2">
          quiere conectarse a NovaFit como <span className="text-foreground font-semibold">{data.user.email}</span> para
          consultar los datos del gimnasio (miembros, planes, inventario, ventas y gastos). Solo lectura.
        </p>
      </div>

      {error === 'failed' && (
        <div className="bg-error/10 border border-error/20 text-error px-4 py-3 rounded-xl text-sm font-medium">
          No se pudo completar la autorización. Inténtalo de nuevo.
        </div>
      )}

      {scopes.length > 0 && (
        <ul className="text-sm flex flex-col gap-1.5">
          {scopes.map((s) => (
            <li key={s} className="flex items-center gap-2">
              <span className="text-success">✓</span>
              {SCOPE_LABELS[s] ?? s}
            </li>
          ))}
        </ul>
      )}

      <p className="text-xs text-muted-foreground">
        Volverás a <span className="font-mono">{redirectHost}</span>. Solo autoriza si tú iniciaste esta conexión.
        Puedes revocar el acceso en cualquier momento.
      </p>

      <form action={decideAuthorizationAction} className="flex gap-3">
        <input type="hidden" name="authorization_id" value={data.authorization_id} />
        <button type="submit" name="decision" value="deny" className="btn btn-secondary flex-1 h-12 rounded-xl">
          Cancelar
        </button>
        <button type="submit" name="decision" value="approve" className="btn btn-primary flex-1 h-12 rounded-xl">
          Autorizar
        </button>
      </form>
    </Shell>
  )
}
