const SITE_ORIGIN = 'https://ale-dart.pl'

const DEFAULT_TITLE =
  'Amatorska Liga e-Darta | Polska Liga Darta Online | Oficjalny Portal Rozgrywek'

const DEFAULT_DESCRIPTION =
  'Oficjalny portal Amatorskiej Ligi e-Darta (ALeD). Tabele, terminarze, statystyki graczy, wyniki na żywo i zapisy do rozgrywek polskiej ligi darta online.'

export interface DocumentSeo {
  /** Tytuł karty i wynik w Google. */
  title?: string
  /** Krótszy tytuł miniatury. Gdy brak, używamy `title`. */
  ogTitle?: string
  description?: string
  ogDescription?: string
  twitterDescription?: string
  path: string
  robots?: string
}

/**
 * Sitemap v1 wskazywał hashe (`/#/terminarz`). Fragment nie dochodzi do Firebase,
 * więc stare widoki mapujemy tutaj, zanim router potraktuje je jak kotwicę.
 */
const LEGACY_HASH_ROUTES: Record<string, string> = {
  '/home': '/',
  '/tabela': '/tabela',
  '/terminarz': '/mecze',
  '/puchar': '/puchar',
  '/zawodnicy': '/zawodnicy',
  '/rankingi': '/rankingi',
  '/newsy': '/news',
  '/archiwum': '/archiwum',
  '/login': '/login',
  '/register': '/register',
  '/moje-konto': '/profil',
  '/admin': '/admin',
  '/poczekalnia': '/',
}

export function legacyHashTarget(hash: string): string | null {
  if (!hash.startsWith('#/')) return null
  const raw = hash.slice(1).split(/[?#]/)[0].replace(/\/+$/, '') || '/'
  const path = raw.startsWith('/') ? raw : `/${raw}`
  return LEGACY_HASH_ROUTES[path] ?? null
}

function upsertMeta(attr: 'name' | 'property', key: string, content: string) {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`)
  if (!el) {
    el = document.createElement('meta')
    el.setAttribute(attr, key)
    document.head.appendChild(el)
  }
  el.content = content
}

function upsertCanonical(href: string) {
  let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')
  if (!link) {
    link = document.createElement('link')
    link.rel = 'canonical'
    document.head.appendChild(link)
  }
  link.href = href
}

export function applyDocumentSeo(seo: DocumentSeo) {
  const title = seo.title || DEFAULT_TITLE
  const ogTitle = seo.ogTitle || title
  const description = seo.description || DEFAULT_DESCRIPTION
  const ogDescription = seo.ogDescription || description
  const twitterDescription = seo.twitterDescription || ogDescription
  const path = seo.path && seo.path !== '/' ? seo.path : '/'
  const canonical = `${SITE_ORIGIN}${path}`

  document.title = title
  upsertMeta('name', 'description', description)
  upsertMeta('name', 'robots', seo.robots || 'index, follow')
  upsertMeta('name', 'twitter:title', ogTitle)
  upsertMeta('name', 'twitter:description', twitterDescription)
  upsertMeta('property', 'og:title', ogTitle)
  upsertMeta('property', 'og:description', ogDescription)
  upsertMeta('property', 'og:url', canonical)
  upsertCanonical(canonical)
}
