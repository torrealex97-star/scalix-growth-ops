// CONFIGURACIÓN DEL TENANT DEL SMOKE E2E (CI).
//
// El CI limpia actividad y rota la contraseña de su administrador en cada corrida. Por eso
// NO puede apuntar a un tenant de QA manual: los tenants «qa-e2e» y «qa-manual» son de uso
// manual y quedan reservados. El CI usa su propio tenant («qa-e2e-ci») y sus propios usuarios.
//
// Se puede cambiar el slug con E2E_TENANT_SLUG (p. ej. para una prueba local aislada), pero
// nunca a un slug reservado para QA manual.

export const CI_QA_TENANT_SLUG = 'qa-e2e-ci'

/** Tenants de QA manual: el setup/teardown del CI tiene prohibido tocarlos. */
export const MANUAL_QA_TENANT_SLUGS = ['qa-e2e', 'qa-manual'] as const

export type TenantE2E = {
  slug: string
  emailAdmin: string
  emailColaborador: string
}

const SLUG_VALIDO = /^[a-z0-9][a-z0-9-]{1,40}$/

export function resolverTenantE2E(env: Record<string, string | undefined> = process.env): TenantE2E {
  const slug = (env.E2E_TENANT_SLUG ?? CI_QA_TENANT_SLUG).trim().toLowerCase()
  if (!SLUG_VALIDO.test(slug)) {
    throw new Error(
      `E2E_TENANT_SLUG no es un slug válido («${slug}»): usa minúsculas, números y guiones (2 a 41 caracteres).`
    )
  }
  if ((MANUAL_QA_TENANT_SLUGS as readonly string[]).includes(slug)) {
    throw new Error(
      `E2E_TENANT_SLUG apunta a «${slug}», un tenant de QA manual. El CI solo puede usar su tenant propio («${CI_QA_TENANT_SLUG}»).`
    )
  }
  return {
    slug,
    emailAdmin: `admin@${slug}.test`,
    emailColaborador: `colaborador@${slug}.test`,
  }
}
