import { useEffect, useRef, useState } from 'react'
import { pointerCancel } from '../game/controller'
import { cancelCut, markHelpSeen, openMenu, redo, resetLevel, selectTool, setViewport, undo, useGame, type Tool } from '../game/store'
import { DIFFICULTIES, LEVEL_NAMES } from '../level/types'
import { attachInput } from '../render/input'
import { Renderer } from '../render/renderer'
import { copyShareUrl, HelpDialog, SettingsDialog } from './Dialogs'
import { icons } from './icons'
import { Menu } from './Menu'
import { ResultPanel } from './ResultPanel'
import { Toolbar } from './Toolbar'

function Workbench() {
  const host = useRef<HTMLDivElement>(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    const el = host.current!
    // 每次掛載使用新的 canvas：WebGL context 釋放後無法重用
    const canvas = document.createElement('canvas')
    canvas.setAttribute('aria-label', '放樣圖與左右木條工作區')
    el.append(canvas)
    let dispose = () => {}
    let cancelled = false
    Renderer.create(canvas).then((renderer) => {
      if (cancelled) return renderer.destroy()
      const detach = attachInput(canvas, renderer)
      el.dataset.ready = 'true'
      dispose = () => { detach(); renderer.destroy() }
    }, () => setError(true))
    const observer = new ResizeObserver(() => setViewport(el.clientWidth, el.clientHeight))
    observer.observe(el)
    return () => {
      cancelled = true
      observer.disconnect()
      dispose()
      delete el.dataset.ready
      canvas.remove()
    }
  }, [])
  return <div className="workbench" ref={host}>{error && <p className="fatal">此瀏覽器無法啟用 WebGL，請更新瀏覽器或開啟硬體加速。</p>}</div>
}

const TOOL_KEYS: Record<string, Tool> = { 1: 'hand', 2: 'ruler', 3: 'compass', 4: 'pencil' }

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useGame.getState()
      if (s.screen !== 'play' || document.querySelector('dialog[open]') || e.target instanceof HTMLInputElement) return
      const key = e.key.toLowerCase()
      if (e.ctrlKey || e.metaKey) {
        if (key !== 'z' && key !== 'y') return
        e.preventDefault()
        if (key === 'y' || e.shiftKey) redo()
        else undo()
      } else if (key === 'escape') {
        if (s.faces) cancelCut()
        else pointerCancel()
      } else if (TOOL_KEYS[key] && !s.faces && !s.outcome && !s.merging) selectTool(TOOL_KEYS[key])
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])
}

function Toast() {
  const toast = useGame((s) => s.toast)
  return <div className="toast-slot" role="status">{toast && <p key={toast.id} className="toast">{toast.text}</p>}</div>
}

export function App() {
  const { screen, level, endless, round, outcome } = useGame()
  const [dialog, setDialog] = useState<'settings' | 'help' | null>(null)
  useShortcuts()
  useEffect(() => {
    if (screen === 'play' && !useGame.getState().saved.seenHelp) {
      setDialog('help')
      markHelpSeen()
    }
  }, [screen])
  const info = DIFFICULTIES[level.difficulty]

  return (
    <>
      {screen === 'menu' ? <Menu /> : (
        <div className="game">
          <header className="topbar">
            <button className="square" onClick={openMenu} aria-label="回主選單" title="回主選單">{icons.home}</button>
            <h1>Craftometry<span>工匠幾何</span></h1>
            <p className="badge">
              LEVEL 0{level.difficulty}<span> · {info.name}</span>
              <small>{LEVEL_NAMES[level.type]}{endless && ` · 無盡第 ${round} 關`}</small>
            </p>
            <button className="seed" onClick={() => copyShareUrl(level.code)} title="複製此關卡的分享連結">Seed <b>#{level.code}</b></button>
            <button className="square" onClick={resetLevel} aria-label="重置關卡" title="重置關卡">{icons.reset}</button>
            <button className="square" onClick={() => setDialog('settings')} aria-label="設定" title="設定">{icons.gear}</button>
            <button className="square" onClick={() => setDialog('help')} aria-label="說明" title="說明">{icons.help}</button>
          </header>
          <Workbench />
          {outcome && <ResultPanel outcome={outcome} />}
          <Toolbar />
        </div>
      )}
      <Toast />
      {dialog === 'settings' && <SettingsDialog onClose={() => setDialog(null)} />}
      {dialog === 'help' && <HelpDialog onClose={() => setDialog(null)} />}
    </>
  )
}
