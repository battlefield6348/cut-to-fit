import { createRoot } from 'react-dom/client'
import { startAudio } from './game/audio'
import { startFromCode, toast, useGame } from './game/store'
import { App } from './ui/App'
import './ui/style.css'

startAudio()

const shared = new URLSearchParams(location.search).get('seed')
if (shared && !startFromCode(shared)) toast(`無法辨識種子碼「${shared.slice(0, 20)}」`)

// 網址隨關卡更新，直接複製網址即可分享同一關
useGame.subscribe((s, prev) => {
  if (s.screen === prev.screen && s.level === prev.level) return
  history.replaceState(null, '', s.screen === 'play' ? `?seed=${s.level.code}` : location.pathname)
})

createRoot(document.getElementById('root')!).render(<App />)
