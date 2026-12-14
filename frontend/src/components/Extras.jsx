import { useState } from 'react'
import { chatApi } from '../api.js'
import { download } from '../files.js'

export function Options({studio,chats}) {
  const {state,update}=studio
  const settings=[
    ['interfaceLanguage','Menus and dictation',['English','Telugu','Hindi']],
    ['style','Response style',['Automatic','Concise','Detailed','Professional','Beginner-friendly']],
    ['language','Reply language',['Automatic','English','Telugu','Hindi','Spanish','French','German','Tamil']],
    ['background','Chat background',['Theme default','Dots','Grid']],
    ['font','Chat font',['System','Serif','Monospace']]
  ]
  const runs=state.runs || []
  return <section><h3>Personalization</h3>{settings.map(([key,label,choices])=><label className="setting-field" key={key}>{label}<select value={state[key] || choices[0]} onChange={e=>update({[key]:e.target.value})}>{choices.map(c=><option key={c}>{c}</option>)}</select></label>)}
    <label className="setting-field">Pattern colour<input type="color" value={state.tint || '#84959a'} onChange={e=>update({tint:e.target.value})}/></label>
    <h3>Usage dashboard</h3><p>{chats.length} saved conversations. {runs.reduce((n,r)=>n+(r.messages ?? 2),0)} messages across {runs.length} completed replies measured in this browser (latest 500).</p>
    {[...new Set(runs.map(r=>r.model))].map(model=>{const rows=runs.filter(r=>r.model===model);return <p key={model}>{model} · {rows.length} replies · average {(rows.reduce((n,r)=>n+r.ms,0)/rows.length/1000).toFixed(1)} seconds</p>})}
  </section>
}
export function Canvas({initial,save,close}) {
  const [value,setValue]=useState(initial)
  return <aside className="canvas-pane"><header><strong>Canvas</strong><button onClick={close}>Close canvas</button></header><textarea aria-label="Canvas editor" value={value} onChange={e=>{setValue(e.target.value);save(e.target.value)}}/><button onClick={()=>download(value,'atlas-canvas.md')}>Download canvas</button></aside>
}
export async function summarize(id) {
  const result=await chatApi.export(id,'text')
  const sentences=result.content.split(/\n+|(?<=[.!?])\s+/).map(s=>s.trim()).filter(s=>s.length>18)
  const counts=new Map()
  const words=s=>s.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu)||[]
  for(const s of sentences) for(const w of new Set(words(s))) counts.set(w,(counts.get(w)||0)+1)
  const ranked=sentences.map((s,i)=>({s,i,score:words(s).reduce((n,w)=>n+Math.log1p(counts.get(w)),0)/Math.max(1,words(s).length)}))
  return ranked.sort((a,b)=>b.score-a.score).slice(0,6).sort((a,b)=>a.i-b.i).map(x=>'• '+x.s.slice(0,450)).join('\n\n') || result.content.slice(0,1000)
}
