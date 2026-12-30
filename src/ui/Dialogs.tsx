import { useState } from 'react'
import { shareUrl, startFromCode, toast, updateSettings, useGame } from '../game/store'
import { Dialog } from './Dialog'

export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const settings = useGame((s) => s.saved.settings)
  return (
    <Dialog title="設定" onClose={onClose}>
      <label className="switch">
        <input type="checkbox" checked={settings.snap} onChange={(e) => updateSettings({ snap: e.target.checked })} />
        <span>操作吸附<small>靠近頂點、交點與線條時自動對準</small></span>
      </label>
      <label className="switch">
        <input type="checkbox" checked={settings.sound} onChange={(e) => updateSettings({ sound: e.target.checked })} />
        <span>音效</span>
      </label>
      <h3>種子碼</h3>
      <SeedForm onStarted={onClose} />
    </Dialog>
  )
}

export function SeedForm({ onStarted }: { onStarted?: () => void }) {
  const [code, setCode] = useState('')
  const [invalid, setInvalid] = useState(false)
  return (
    <form
      className="seed-form"
      onSubmit={(e) => {
        e.preventDefault()
        if (startFromCode(code)) onStarted?.()
        else setInvalid(true)
      }}
    >
      <input
        value={code}
        onChange={(e) => { setCode(e.target.value); setInvalid(false) }}
        placeholder="例如 3-7F3A9C"
        aria-label="種子碼"
        aria-invalid={invalid}
        maxLength={15}
        autoComplete="off"
        spellCheck={false}
      />
      <button disabled={!code.trim()}>開始這一關</button>
      {invalid && <p role="alert">格式為「難度-種子」，難度 1–5，種子為 1–12 個英數字。</p>}
    </form>
  )
}

export async function copyShareUrl(code: string) {
  try {
    await navigator.clipboard.writeText(shareUrl(code))
    toast('已複製此關卡的分享連結')
  } catch {
    toast(`種子碼：${code}`)
  }
}

export function HelpDialog({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="工匠手冊" onClose={onClose}>
      <div className="help">
        <p>裁切右側木板，讓它完美填滿左側的施工區域。沒有尺寸標註，也沒有標準解法。</p>
        <h3>一個可靠的起手式</h3>
        <ol>
          <li><b>直尺</b>：拖曳尺身靠近牆角，邊緣會對準；再拖曳另一端的黃銅鈕，讓邊緣通過第二個牆角。</li>
          <li>把直尺拖到木板上。移動時<b>角度不變</b>，所以能畫出與牆面平行的線。</li>
          <li><b>圓規</b>：針腳放在一個牆角，「開口」調到下一個牆角，再把圓規移到木板上，距離就搬過去了。</li>
          <li><b>鉛筆</b>：靠著直尺邊緣拖曳即可畫直線；點一下是定位點。</li>
          <li>用「指定裁切」點選要下刀的線段，按<b>裁切</b>，選擇要保留的部分。</li>
          <li>用<b>移動</b>把材料拖進施工區，角會對上牆角，然後<b>提交</b>。</li>
        </ol>
        <h3>圓柱與圓弧牆</h3>
        <p>在圓周上點三個定位點，對相鄰兩點各畫一對等半徑的圓，連接交點即為中垂線；兩條中垂線的交點就是圓心。</p>
        <p>也可以用圓規的「輪廓轉印」：針腳抵住牆面，沿牆拖曳筆腳，牆的形狀就會等距畫在木板上。</p>
        <h3>快捷鍵</h3>
        <ul className="keys">
          <li><kbd>1</kbd>–<kbd>4</kbd> 移動、直尺、圓規、鉛筆</li>
          <li><kbd>滾輪</kbd> 縮放，<kbd>空白鍵</kbd>＋拖曳平移</li>
          <li><kbd>Ctrl</kbd>＋<kbd>Z</kbd>／<kbd>Y</kbd> 復原、重做</li>
          <li><kbd>Shift</kbd>＋拖曳直尺：沿尺的方向滑動</li>
          <li><kbd>Shift</kbd>＋指定裁切：選取整條線</li>
        </ul>
      </div>
    </Dialog>
  )
}
