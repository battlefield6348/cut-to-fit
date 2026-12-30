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
        <p>左右各有一根木條，兩片都裁切過，合起來要剛好符合中間放樣圖的外形，而且沒有縫隙。圖上的虛線只是參考切法，接縫要怎麼走由你決定。</p>
        <p>碰到什麼就操作什麼，不必先切換工具。手機上用兩指縮放與平移，操作時手指旁會出現放大鏡。</p>
        <h3>一個可靠的起手式</h3>
        <ol>
          <li><b>直尺</b>：拖尺身靠近放樣圖的轉角，邊緣會對準；再拖曳另一端的黃銅鈕，讓邊緣通過第二個轉角。</li>
          <li>把直尺拖到木條上。移動時<b>角度不變</b>，所以能畫出與放樣圖平行的線。木條歪了就點一下木條，用旁邊的圓鈕轉到與放樣圖平行。</li>
          <li><b>圓規</b>：針腳放在木條末端的角，拖紅圈把開口調到接合處的轉角，再拖綠圈把圓規移到木條上對應的角，距離就搬過去了。拖<b>黃鈕</b>可以畫弧。</li>
          <li><b>畫直線</b>：直接沿著直尺的刻度邊拖曳，不必先選鉛筆。<b>鉛筆</b>用來徒手畫線和點定位點，再按一次就放下。</li>
          <li>點一下畫好的線，就設為裁切線（再點一次取消）。按<b>裁切</b>，選擇要保留的部分。</li>
          <li>兩片都切好後按<b>提交</b>，左右兩片會滑到中間接合並評分，不必自己拖過去。木料留太多會互相卡住，合不起來。</li>
        </ol>
        <h3>牆角斜接</h3>
        <p>外牆角是木條包住凸出的牆，內牆角是木條靠在凹進的牆裡。兩根木條各靠一面牆，在牆角合起來。可以兩片都切斜口，也可以讓一片通到底，或切一段直、一段斜。切斜口時要注意：寬度不同時，斜口不會剛好平分夾角：請從內角連到外角。</p>
        <h3>牆角大小板</h3>
        <p>兩片一寬一窄，斜口會明顯偏向窄的那片，不能照 45 度切。用直尺對準內角與外角，再把角度搬到木條上。</p>
        <h3>牆角管線</h3>
        <p>管線從接縫正中間穿過，兩片各挖半圓，合起來剛好包住管子。圓心就在接縫線上，也是管線兩端轉角的中點。</p>
        <h3>圓弧榫</h3>
        <p>在圓弧上點三個定位點，對相鄰兩點各畫一對等半徑的圓，連接交點即為中垂線；兩條中垂線的交點就是圓心。</p>
        <p>也可以用圓規的「輪廓轉印」：針腳抵住接合線，沿線拖曳筆腳，同樣的形狀就會等距畫在木條上。</p>
        <h3>快捷鍵</h3>
        <ul className="keys">
          <li><kbd>1</kbd>–<kbd>4</kbd> 放下鉛筆、直尺、圓規、鉛筆</li>
          <li><kbd>滾輪</kbd> 縮放，<kbd>空白鍵</kbd>＋拖曳平移</li>
          <li><kbd>Ctrl</kbd>＋<kbd>Z</kbd>／<kbd>Y</kbd> 復原、重做</li>
          <li><kbd>Shift</kbd>＋拖曳直尺：沿尺的方向滑動</li>
          <li><kbd>Shift</kbd>＋點線：把整條線設為裁切線</li>
        </ul>
      </div>
    </Dialog>
  )
}
