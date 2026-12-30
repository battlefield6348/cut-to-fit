import { onGameEvent } from './events'
import { useGame } from './store'

let ctx: AudioContext | null = null

function tone(freq: number, at: number, length: number, volume: number) {
  const osc = ctx!.createOscillator()
  const gain = ctx!.createGain()
  osc.type = 'sine'
  osc.frequency.value = freq
  const t = ctx!.currentTime + at
  gain.gain.setValueAtTime(0, t)
  gain.gain.linearRampToValueAtTime(volume, t + 0.01)
  gain.gain.exponentialRampToValueAtTime(0.0001, t + length)
  osc.connect(gain).connect(ctx!.destination)
  osc.start(t)
  osc.stop(t + length)
}

/** 帶通雜訊：鉛筆摩擦與鋸木聲。 */
function noise(freq: number, length: number, volume: number) {
  const buffer = ctx!.createBuffer(1, ctx!.sampleRate * length, ctx!.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * Math.sin((Math.PI * i) / data.length)
  const src = ctx!.createBufferSource()
  src.buffer = buffer
  const filter = ctx!.createBiquadFilter()
  filter.type = 'bandpass'
  filter.frequency.value = freq
  const gain = ctx!.createGain()
  gain.gain.value = volume
  src.connect(filter).connect(gain).connect(ctx!.destination)
  src.start()
}

export const startAudio = () => onGameEvent((e) => {
  if (!useGame.getState().saved.settings.sound) return
  ctx ??= new AudioContext() // 首次事件必定來自使用者操作，符合瀏覽器自動播放限制
  switch (e.type) {
    case 'snapped': return tone(1400, 0, 0.05, 0.03)
    case 'drawn': return noise(3200, 0.16, 0.12)
    case 'joined': return tone(170, 0, 0.16, 0.25)
    case 'bumped':
      tone(120, 0, 0.12, 0.3)
      return noise(500, 0.09, 0.35)
    case 'cut': return noise(900, 0.5, 0.4)
    case 'submitted':
      if (e.grade === 'S') [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.11, 1.4, 0.09))
      else if (e.grade === 'D') tone(220, 0, 0.4, 0.09)
      else [392, 523].forEach((f, i) => tone(f, i * 0.12, 0.6, 0.08))
  }
})
