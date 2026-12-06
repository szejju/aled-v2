/**
 * Krótkie efekty maszyny losującej. Sam Web Audio API, bez plików.
 */
import { onUnmounted, ref } from 'vue'

export function useDrawAudio() {
  const enabled = ref(true)
  let ctx: AudioContext | null = null
  let closed = false

  function context(): AudioContext | null {
    if (!enabled.value || closed || typeof window === 'undefined') return null
    if (!ctx) ctx = new window.AudioContext()
    if (ctx.state === 'suspended') void ctx.resume()
    return ctx
  }

  function tone(freq: number, duration: number, type: OscillatorType, gainValue: number, delay = 0) {
    const audio = context()
    if (!audio) return
    const start = audio.currentTime + delay
    const osc = audio.createOscillator()
    const gain = audio.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(freq, start)
    gain.gain.setValueAtTime(gainValue, start)
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration)
    osc.connect(gain)
    gain.connect(audio.destination)
    osc.start(start)
    osc.stop(start + duration + 0.02)
  }

  function click() {
    tone(740, 0.035, 'square', 0.03)
  }

  function chord() {
    tone(523.25, 0.18, 'triangle', 0.05)
    tone(659.25, 0.22, 'triangle', 0.04)
    tone(783.99, 0.28, 'triangle', 0.035)
  }

  function fanfare() {
    const notes = [523.25, 659.25, 783.99, 1046.5]
    notes.forEach((freq, index) => tone(freq, 0.2, 'square', 0.035, index * 0.11))
    tone(1046.5, 0.42, 'triangle', 0.045, 0.4)
  }

  function toggle() {
    enabled.value = !enabled.value
    if (enabled.value) context()
  }

  function dispose() {
    closed = true
    const current = ctx
    ctx = null
    if (current) void current.close()
  }

  onUnmounted(dispose)

  return { enabled, click, chord, fanfare, toggle, dispose }
}
