import { chatApi } from '../api.js'
import { useEffect, useRef, useState } from 'react'

const defaults = [
  ['Coding', 'Act as a software engineer. Provide runnable code, explain tradeoffs and suggest tests.'],
  ['Writing', 'Act as an editor. Improve clarity, preserve the intended meaning and offer polished wording.'],
  ['Learning', 'Act as a tutor. Use examples, explain vocabulary and check understanding.'],
  ['Interview', 'Act as an interviewer. Ask one question at a time, then give specific feedback.']
].map(([name,text]) => ({name,text}))

export function useStudio(userId) {
  const key = 'atlas-studio:' + userId
  const [state, setState] = useState(() => {
    const initial = { memory:'', assistants:defaults, chosen:'', prompts:[], projects:[], folders:{}, drafts:{} }
    try { return {...initial, ...JSON.parse(localStorage.getItem(key))} } catch { return initial }
  })
  const [storageError,setStorageError] = useState(false)
  useEffect(() => {
    if (!userId) return
    try { localStorage.setItem(key,JSON.stringify(state)) }
    catch { setStorageError(true) }
  },[key,state,userId])
  function update(changes) {
    setState(old => ({...old,...(typeof changes === 'function' ? changes(old) : changes)}))
  }
  function saveDraft(id,value) {
    update(old => {
      const drafts = {...old.drafts}
      if (value) drafts[id || 'new'] = value
      else delete drafts[id || 'new']
      return {drafts}
    })
  }
  function move(id,project) { update(old => ({folders:{...old.folders,[id]:project}})) }
  const assistant = state.assistants.find(item=>item.name === state.chosen)?.text || ''
  return { state, update, saveDraft, move, assistant, storageError }
}

export function Studio({studio,close,insert,active,project,chooseProject,draft,chats,temporary,openChat,busy}) {
  const {state,update,move} = studio
  const dialog = useRef(null)
  const [tab,setTab] = useState('Assistants')
  const [name,setName] = useState('')
  const [text,setText] = useState('')
  const [memory,setMemory] = useState(state.memory)
  const [notice,setNotice] = useState('')
  useEffect(()=>{
    const el = dialog.current
    el.showModal()
    return ()=>el.close()
  },[])
  const assistants = tab === 'Assistants'
  const projects = tab === 'Projects'
  const key = assistants ? 'assistants' : projects ? 'projects' : 'prompts'
  const [files,setFiles] = useState([])
  useEffect(()=>{
    if (tab !== 'Projects') return
    let alive=true
    chatApi.projectFiles().then(data=>{if(alive) setFiles(data.files)}).catch(error=>{if(alive) setNotice(error.message)})
    return ()=>{alive=false}
  },[tab])
  function reset() { setName(''); setText(''); setNotice('') }
  function save(e) {
    e.preventDefault()
    const title = name.trim()
    if (!title || (!projects && !text.trim())) return
    const items = state[key].filter(i=>i.name!==title)
    update({[key]:[...items,{name:title,text:projects?'':text.trim()}]})
    if (projects) chooseProject(title)
    reset(); setNotice('Saved '+title)
  }
  function remove(title) {
    const changes = {[key]:state[key].filter(i=>i.name!==title)}
    if (projects) {
      changes.folders = Object.fromEntries(Object.entries(state.folders).filter(([,value])=>value!==title))
      if (project === title) chooseProject('')
    }
    if (assistants && state.chosen === title) changes.chosen = ''
    update(changes)
  }
  return <dialog ref={dialog} className="workspace-dialog studio" aria-label="Chat tools" onCancel={close}>
    <header><h2>Chat tools</h2><button onClick={close}>Close</button></header>
    <div className="tool-tabs">{['Assistants','Memory','Projects','Prompts'].map(label=><button key={label} aria-pressed={tab===label} onClick={()=>{ reset(); setTab(label) }}>{label}</button>)}</div>
    {tab==='Memory' ? <>
      <p>Save preferences for future conversations in this browser. Atlas includes these notes in regular prompts. Temporary chats skip memory.</p>
      <label className="setting-field">What should Atlas remember?<textarea rows="6" maxLength={1500} placeholder="I prefer short explanations and Python examples." value={memory} onChange={e=>setMemory(e.target.value)}/></label>
      <button onClick={()=>{update({memory:memory.trim()});setNotice('Memory saved')}}>Save memory</button>
      <button onClick={()=>{update({memory:''});setMemory('');setNotice('Memory cleared')}}>Clear memory</button>
    </> : <>
      <p>{projects?'Group chats and their attachments. Removing a folder keeps its conversations.':assistants?'Choose an assistant for your next replies or write your own instructions.':'Save reusable prompts and insert them into the message box.'}</p>
      {assistants && <button aria-pressed={!state.chosen} onClick={()=>update({chosen:''})}>Default Atlas</button>}
      {projects && active && !temporary && <label className="setting-field">Current conversation<select value={state.folders[active] || ''} onChange={e=>move(active,e.target.value)}><option value="">Unfiled</option>{state.projects.map(p=><option key={p.name}>{p.name}</option>)}</select></label>}
      {state[key].map(item=><div className="tool-row" key={item.name}>
        <button aria-pressed={assistants?state.chosen===item.name:projects?project===item.name:undefined} onClick={()=>{
          if (projects) chooseProject(item.name)
          else if (assistants) update({chosen:item.name})
          else insert(item.text)
          close()
        }}>{item.name}{projects && ' ('+chats.filter(c=>state.folders[c.id]===item.name).length+')'}</button>
        {!projects && <button onClick={()=>{setName(item.name);setText(item.text)}}>Edit</button>}
        <button aria-label={'Remove '+item.name} onClick={()=>remove(item.name)}>Remove</button>
      </div>)}
      {projects && project && <section><h3>Files in {project}</h3>
        {files.filter(f=>state.folders[f.conversationId]===project).map(f=><div className="tool-row" key={f.id}><button disabled={busy} onClick={()=>{close();openChat(f.conversationId)}}>{f.name} · {f.title}</button></div>)}
        {!files.some(f=>state.folders[f.conversationId]===project) && <p>Attach files in a chat in this folder to see them here.</p>}
      </section>}
      <form onSubmit={save}>
        <label className="setting-field">{projects?'Folder name':assistants?'Assistant name':'Prompt name'}<input required maxLength={60} value={name} onChange={e=>setName(e.target.value)}/></label>
        {!projects && <label className="setting-field">{assistants?'Instructions':'Prompt text'}<textarea required rows="4" maxLength={assistants?1500:8000} value={text} onChange={e=>setText(e.target.value)}/></label>}
        {!projects && !assistants && !temporary && draft && <button type="button" onClick={()=>setText(draft)}>Use current draft</button>}
        <button type="submit">{projects?'Create folder':assistants?'Save assistant':'Save prompt'}</button>
      </form>
    </>}
    {notice && <p role="status">{notice}</p>}
  </dialog>
}
