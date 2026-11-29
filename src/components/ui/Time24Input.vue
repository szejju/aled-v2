<script setup lang="ts">
/**
 * Godzina 00–23 i minuty 00–59.
 * Natywny input type="time" na Windowsie pokazuje AM/PM i nie da się tego wymusić.
 */
const model = defineModel<string>({ required: true })

withDefaults(defineProps<{ disabled?: boolean }>(), { disabled: false })

const hours = Array.from({ length: 24 }, (_, index) => String(index).padStart(2, '0'))
const minutes = Array.from({ length: 60 }, (_, index) => String(index).padStart(2, '0'))

function parts(): { hour: string; minute: string } | null {
  const match = /^(\d{2}):(\d{2})$/.exec(model.value)
  return match ? { hour: match[1], minute: match[2] } : null
}

function setHour(value: string) {
  if (value === '') {
    model.value = ''
    return
  }
  model.value = `${value}:${parts()?.minute ?? '00'}`
}

function setMinute(value: string) {
  const hour = parts()?.hour
  if (value === '' || !hour) {
    model.value = ''
    return
  }
  model.value = `${hour}:${value}`
}
</script>

<template>
  <div class="flex w-full items-center gap-2">
    <select
      :value="parts()?.hour ?? ''"
      :disabled="disabled"
      aria-label="Godzina"
      class="min-w-0 flex-1 rounded-xl border border-line bg-surface-2 px-3 py-3 text-center font-display text-base font-extrabold tabular-nums text-fg focus:border-lime focus:outline-none disabled:opacity-50"
      @change="setHour(($event.target as HTMLSelectElement).value)"
    >
      <option value="">––</option>
      <option v-for="hour in hours" :key="hour" :value="hour">{{ hour }}</option>
    </select>
    <span class="font-display text-lg font-black text-muted" aria-hidden="true">:</span>
    <select
      :value="parts()?.minute ?? ''"
      :disabled="disabled || !parts()"
      aria-label="Minuta"
      class="min-w-0 flex-1 rounded-xl border border-line bg-surface-2 px-3 py-3 text-center font-display text-base font-extrabold tabular-nums text-fg focus:border-lime focus:outline-none disabled:opacity-50"
      @change="setMinute(($event.target as HTMLSelectElement).value)"
    >
      <option value="">––</option>
      <option v-for="minute in minutes" :key="minute" :value="minute">{{ minute }}</option>
    </select>
  </div>
</template>
