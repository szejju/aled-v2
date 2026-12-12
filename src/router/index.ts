import { watch } from 'vue'
import { createRouter, createWebHistory } from 'vue-router'
import HomeView from '@/views/HomeView.vue'
import { useAuth } from '@/composables/useAuth'
import { applyDocumentSeo, legacyHashTarget } from '@/router/seo'

declare module 'vue-router' {
  interface RouteMeta {
    /** Pełny `document.title`. */
    title?: string
    description?: string
    ogTitle?: string
    ogDescription?: string
    twitterDescription?: string
    /** Nadpisuje domyślne `index, follow`. Trasy z `requiresAuth` i tak dostają `noindex`. */
    robots?: string
    /** Wymaga zalogowania. Spełnia je gracz, sędzia i konto z obiema rolami. */
    requiresAuth?: boolean
    /** Tylko panel sędziego. Nie dotyczy tras gracza. */
    requiresAdmin?: boolean
  }
}

/**
 * Router podstron aplikacji.
 * - `/`       -> HomeView (siatka bento „Centrum ligi”)
 * - `/tabela` -> StandingsView (tabela ligowa, port starego `window.initTabela()`)
 *
 * `createWebHistory` daje czyste URL-e (bez `#`). Wymaga fallbacku do index.html
 * na dev serwerze (vite robi to domyślnie) oraz po stronie hosta produkcyjnego
 * (np. vercel.json / nginx `try_files $uri /index.html`).
 */
const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/',
      name: 'home',
      component: HomeView,
      meta: {
        title: 'Amatorska Liga e-Darta | Polska Liga Darta Online | Oficjalny Portal Rozgrywek',
        ogTitle: 'Amatorska Liga e-Darta | Oficjalny Portal Rozgrywek',
        description:
          'Oficjalny portal Amatorskiej Ligi e-Darta (ALeD). Tabele, terminarze, statystyki graczy, wyniki na żywo i zapisy do rozgrywek polskiej ligi darta online.',
        ogDescription: 'Ogólnopolska liga e-darta online. Tabele, terminarze, rankingi i puchar ligi.',
        twitterDescription: 'Oficjalny portal ligi e-darta. Tabele, terminarze i wyniki.',
      },
    },
    {
      // Lazy import -> osobny chunk tylko dla podstrony tabeli.
      path: '/tabela',
      name: 'standings',
      component: () => import('@/views/StandingsView.vue'),
      meta: {
        title: 'Tabela Ligowa | Amatorska Liga e-Darta',
        description: 'Bieżąca klasyfikacja i tabele wszystkich dywizji Amatorskiej Ligi e-Darta.',
      },
    },
    {
      // Terminarz meczów
      path: '/mecze',
      name: 'schedule',
      component: () => import('@/views/ScheduleView.vue'),
      meta: {
        title: 'Terminarz i Wyniki Spotkań | Amatorska Liga e-Darta',
        description: 'Harmonogram meczów, daty spotkań i aktualne wyniki kolejek w lidze darta.',
      },
    },
    {
      // Puchar Ligi
      path: '/puchar',
      name: 'cup',
      component: () => import('@/views/CupView.vue'),
      meta: {
        title: 'Puchar Ligi e-Darta | Faza Grupowa i Pucharowa',
        description: 'Rozgrywki Pucharu Amatorskiej Ligi e-Darta. Drabinka pucharowa, tabele grupowe i mecze.',
      },
    },
    {
      // Zawodnicy - Gablota Osiągnięć
      path: '/zawodnicy',
      name: 'players',
      component: () => import('@/views/PlayersView.vue'),
      meta: {
        title: 'Karty Zawodników i Profile | Amatorska Liga e-Darta',
        description: 'Profile graczy, statystyki, średnie meczowe i gabloty pucharowe uczestników ligi.',
      },
    },
    {
      // Rankingi - pełne statystyki (port starego `window.initRankingi()`)
      path: '/rankingi',
      name: 'rankings',
      component: () => import('@/views/RankingsView.vue'),
      meta: {
        title: 'Rankingi Indywidualne i Statystyki | Amatorska Liga e-Darta',
        description: 'Rankingi średnich, maksów (180), najwyższych zejść i Power Ranking (DPI).',
      },
    },
    {
      // Newsy – aktualności ligowe
      path: '/news',
      name: 'news',
      component: () => import('@/views/NewsView.vue'),
      meta: {
        title: 'Aktualności i Komunikaty | Amatorska Liga e-Darta',
        description: 'Najważniejsze wiadomości, komunikaty sędziowskie i artykuły ligowe.',
      },
    },
    {
      // Pojedynczy news
      path: '/news/:id',
      name: 'news-detail',
      component: () => import('@/views/NewsView.vue'),
      meta: {
        title: 'Aktualność | Amatorska Liga e-Darta',
        description: 'Artykuł z aktualności Amatorskiej Ligi e-Darta.',
      },
    },
    {
      // Archiwum Ligi – historia minionych sezonów
      path: '/archiwum',
      name: 'archive',
      component: () => import('@/views/ArchiveView.vue'),
      meta: {
        title: 'Archiwum Sezonów | Amatorska Liga e-Darta',
        description: 'Historia, tabele i wyniki z poprzednich edycji Amatorskiej Ligi e-Darta.',
      },
    },
    {
      path: '/login',
      name: 'login',
      component: () => import('@/views/LoginView.vue'),
      meta: {
        title: 'Logowanie Zawodnika | Amatorska Liga e-Darta',
        description: 'Panel logowania zawodnika i administratora ligi e-darta.',
      },
    },
    {
      path: '/register',
      name: 'register',
      component: () => import('@/views/RegisterView.vue'),
      meta: {
        title: 'Rejestracja Zawodnika | Dołącz do Ligi',
        description: 'Zarejestruj się i dołącz do kolejnego sezonu Amatorskiej Ligi e-Darta.',
      },
    },
    {
      path: '/profil',
      name: 'profile',
      component: () => import('@/views/ProfileView.vue'),
      meta: {
        title: 'Panel Zawodnika | Amatorska Liga e-Darta',
        description: 'Zarządzanie kontem gracza, planowanie meczów i zgłaszanie wyników.',
        requiresAuth: true,
      },
    },
    {
      // Alias /player → profil gracza (spójność z linkami w headerze)
      path: '/player',
      redirect: { name: 'profile' },
    },
    {
      path: '/lato',
      name: 'SummerHome',
      component: () => import('@/views/summer/SummerDashboard.vue'),
      meta: {
        title: 'Zapisy Ligi Lato | Amatorska Liga e-Darta',
        description: 'Zapisy i grupy Ligi Lato w Amatorskiej Lidze e-Darta.',
        requiresAuth: true,
      },
    },
    {
      path: '/lato/tabela',
      name: 'SummerStandings',
      component: () => import('@/views/summer/SummerStandings.vue'),
      meta: {
        title: 'Tabela Ligi Lato | Amatorska Liga e-Darta',
        description: 'Klasyfikacja Ligi Lato w Amatorskiej Lidze e-Darta.',
        requiresAuth: true,
      },
    },
    {
      // Terminarz jest publiczny: węzeł schedule ma odczyt bez logowania.
      path: '/lato/terminarz',
      name: 'SummerSchedule',
      component: () => import('@/views/summer/SummerSchedule.vue'),
      meta: {
        title: 'Terminarz Ligi Lato | Amatorska Liga e-Darta',
        description: 'Terminarz i wyniki meczów Ligi Lato.',
      },
    },
    {
      path: '/lato/protokol/:matchId',
      name: 'SummerMatchModal',
      component: () => import('@/components/summer/SummerMatchModal.vue'),
      meta: {
        title: 'Protokół Ligi Lato | Amatorska Liga e-Darta',
        description: 'Protokół meczu Ligi Lato.',
        requiresAuth: true,
      },
    },
    {
      // Panel administratora (placeholder – docelowo AdminView)
      path: '/admin',
      name: 'admin',
      component: () => import('@/views/AdminView.vue'),
      meta: {
        title: 'Panel Administratora | Centrum Dowodzenia Ligi',
        description: 'Panel sędziowski do zarządzania rozgrywkami darta online.',
        requiresAuth: true,
        requiresAdmin: true,
      },
    },
    {
      // Ukryty podgląd modali. Brak linku w nawigacji. Nic stąd nie zapisuje do bazy.
      path: '/debug-modals',
      name: 'debug-modals',
      component: () => import('@/views/debug/ModalsSandbox.vue'),
      meta: {
        title: 'Sandbox modali | Amatorska Liga e-Darta',
        description: 'Wewnętrzny podgląd modali.',
        robots: 'noindex, nofollow',
      },
    },
    {
      // Zamiast białego ekranu wracamy na stronę główną.
      path: '/:pathMatch(.*)*',
      name: 'not-found',
      redirect: { name: 'home' },
    },
  ],
  /**
   * Nawigacja z hashem ('/#mecze') działa teraz także spoza strony głównej:
   * router najpierw wchodzi na `/`, a potem sam przewija do sekcji.
   */
  scrollBehavior(to, from, savedPosition) {
    if (savedPosition) return savedPosition
    if (to.hash) return { el: to.hash, top: 96, behavior: 'smooth' }
    if (to.path !== from.path) return { top: 0 }
    return false
  },
})

/**
 * Guard nie rozdziela światów na wyłączność.
 * /profil, /mecze i pozostałe trasy gracza są otwarte dla sędziego,
 * który jest też zawodnikiem. requiresAdmin zamyka wyłącznie /admin.
 */
router.beforeEach(async (to) => {
  const legacy = legacyHashTarget(to.hash)
  if (legacy) return { path: legacy, replace: true }

  const auth = useAuth()
  if (auth.loading.value) {
    await new Promise<void>((resolve) => {
      const stop = watch(
        auth.loading,
        (pending) => {
          if (!pending) {
            stop()
            resolve()
          }
        },
        { immediate: true },
      )
    })
  }

  const needsAuth = to.matched.some((record) => record.meta.requiresAuth || record.meta.requiresAdmin)
  if (needsAuth && !auth.isLoggedIn.value) {
    return { name: 'login' }
  }

  if (to.matched.some((record) => record.meta.requiresAdmin) && !auth.isAdmin.value) {
    return { name: 'home' }
  }

  return true
})

router.afterEach((to) => {
  const hidden = to.matched.some((record) => record.meta.requiresAuth || record.meta.requiresAdmin)
  applyDocumentSeo({
    title: typeof to.meta.title === 'string' ? to.meta.title : undefined,
    ogTitle: typeof to.meta.ogTitle === 'string' ? to.meta.ogTitle : undefined,
    description: typeof to.meta.description === 'string' ? to.meta.description : undefined,
    ogDescription: typeof to.meta.ogDescription === 'string' ? to.meta.ogDescription : undefined,
    twitterDescription: typeof to.meta.twitterDescription === 'string' ? to.meta.twitterDescription : undefined,
    path: to.path,
    robots: hidden ? 'noindex, nofollow' : to.meta.robots,
  })
})

export default router
