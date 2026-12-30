import { Texture } from 'pixi.js'

/** 程式產生的可拼貼材質；不依賴外部圖檔。 */
const SIZE = 512

function paint(draw: (ctx: CanvasRenderingContext2D) => void): Texture {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SIZE
  draw(canvas.getContext('2d')!)
  const texture = Texture.from(canvas)
  texture.source.style.addressMode = 'repeat'
  return texture
}

/** 以整數週期的正弦疊加木紋，確保左右與上下皆可無縫拼貼。 */
function wood(base: string, grain: string, lines: number, strength: number): Texture {
  return paint((ctx) => {
    ctx.fillStyle = base
    ctx.fillRect(0, 0, SIZE, SIZE)
    ctx.strokeStyle = grain
    for (let i = 0; i < lines; i++) {
      const y0 = ((i + Math.random() * 0.7) * SIZE) / lines
      const [phase, amp, cycles] = [Math.random() * 6.28, 2 + Math.random() * 5, 1 + Math.floor(Math.random() * 2)]
      ctx.globalAlpha = strength * (0.25 + Math.random() * 0.75)
      ctx.lineWidth = 0.6 + Math.random() * 2
      for (const wrap of [-SIZE, 0, SIZE]) {
        ctx.beginPath()
        for (let x = 0; x <= SIZE; x += 8) {
          const t = (x / SIZE) * Math.PI * 2
          ctx.lineTo(x, y0 + wrap + Math.sin(t * cycles + phase) * amp + Math.sin(t * 3 + phase * 2) * 1.2)
        }
        ctx.stroke()
      }
    }
  })
}

function speckle(base: string, light: string, dark: string, count: number, alpha: number): Texture {
  return paint((ctx) => {
    ctx.fillStyle = base
    ctx.fillRect(0, 0, SIZE, SIZE)
    for (let i = 0; i < count; i++) {
      ctx.globalAlpha = Math.random() * alpha
      ctx.fillStyle = Math.random() < 0.5 ? light : dark
      const s = 1 + Math.random() * 3
      ctx.fillRect(Math.random() * SIZE, Math.random() * SIZE, s, s)
    }
  })
}

export const createTextures = () => ({
  bench: wood('#e6d3b8', '#b8946a', 34, 0.22),
  boards: [wood('#e3b877', '#a9713a', 46, 0.4), wood('#c08a5a', '#6f4526', 46, 0.45)],
  floor: speckle('#e2ddd2', '#ffffff', '#a59d8e', 5000, 0.28),
  wall: speckle('#565355', '#7a7678', '#2f2d2f', 6000, 0.3),
})

export type Textures = ReturnType<typeof createTextures>
