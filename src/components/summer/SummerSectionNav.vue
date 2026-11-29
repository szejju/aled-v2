<script setup lang="ts">
/**
 * Zakładki Ligi Lato.
 * „Zapisy” tylko przy otwartych zapisach i zalogowanym koncie.
 * Po starcie rozgrywek zostają tabela i publiczny terminarz.
 */
import { computed, watch } from 'vue'
import { useAuth } from '@/composables/useAuth'
import { useRtdbValue } from '@/composables/useRtdbValue'
import { asRecord } from '@/utils/rtdb'

defineProps<{
  current: 'zapisy' | 'tabela' | 'terminarz'
}>()

const { isLoggedIn, loading: authLoading } = useAuth()

const settingsNode = useRtdbValue(
  'summer_league/settings',
  (snapshot): boolean => asRecord(snapshot.val())?.registrationOpen === true,
  false,
)

const showSignup = computed(() =>
  isLoggedIn.value && settingsNode.ready.value && !settingsNode.error.value && settingsNode.data.value,
)

watch(
  [authLoading, isLoggedIn],
  ([pending, logged]) => {
    if (pending) return
    if (logged) settingsNode.start()
    else settingsNode.stop()
  },
  { immediate: true },
)

const pill = 'rounded-full px-4 py-2 font-display text-sm font-bold uppercase tracking-[0.1em] transition-colors'
const idle = `${pill} bg-surface-2 text-muted hover:text-fg`
const active = `${pill} bg-amber-500 text-gray-900`
</script>

<template>
  <nav aria-label="Sekcje Ligi Lato" class="flex flex-wrap items-center gap-2">
    <RouterLink
      v-if="showSignup"
      to="/lato"
      :aria-current="current === 'zapisy' ? 'page' : undefined"
      :class="current === 'zapisy' ? active : idle"
    >
      Zapisy
    </RouterLink>
    <RouterLink
      to="/lato/tabela"
      :aria-current="current === 'tabela' ? 'page' : undefined"
      :class="current === 'tabela' ? active : idle"
    >
      Tabela
    </RouterLink>
    <RouterLink
      to="/lato/terminarz"
      :aria-current="current === 'terminarz' ? 'page' : undefined"
      :class="current === 'terminarz' ? active : idle"
    >
      Terminarz
    </RouterLink>
  </nav>
</template>
