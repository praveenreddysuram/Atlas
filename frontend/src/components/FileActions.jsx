import {useEffect,useRef,useState} from 'react'
import {chatApi} from '../api.js'
export function FileActions({mode,active,close,pick,selected,upload,restored,fail}) {
  const dialog=useRef(null)
  const [items,setItems]=useState([]),[pages,setPages]=useState([]),[page,setPage]=useState(mode.page||1)
  const [pdf,setPdf]=useState(false)
  const [chosen,setChosen]=useState(selected)
  useEffect(()=>{
    const el=dialog.current
    el.showModal()
    let alive=true
    async function load(){
      if(mode.kind==='trash'){const data=await chatApi.trash();if(alive)setItems(data.chats)}
      if(mode.kind==='files'&&active){const data=await chatApi.library(active);if(alive)setItems(data.files)}
      if(mode.kind==='preview'){const data=await chatApi.preview(active,mode.documentId);if(alive){setPages(data.pages);setPdf(data.pdf)}}
    }
    load().catch(e=>{if(alive)fail(e.message)})
    return ()=>{alive=false;el.close()}
  },[active,mode,fail])
  const content=pages[page-1]||'', offset=mode.excerpt?content.indexOf(mode.excerpt):-1
  return <dialog className="workspace-dialog" ref={dialog} onCancel={close}><header><h2>{mode.kind==='files'?'Attach files':mode.kind==='trash'?'Trash':mode.name}</h2><button onClick={close}>Close</button></header>
    {mode.kind==='files'&&<><button onClick={upload}>Upload new files</button><p>Select earlier files to use together on your next question.</p>{items.map(i=><label className="setting-toggle" key={i.id}><input type="checkbox" checked={chosen.includes(i.id)} disabled={!chosen.includes(i.id)&&chosen.length>=5} onChange={()=>setChosen(old=>old.includes(i.id)?old.filter(id=>id!==i.id):[...old,i.id])}/>{i.name}</label>)}<button onClick={()=>{pick(chosen);close()}}>Use selection ({chosen.length})</button></>}
    {mode.kind==='trash'&&<>{!items.length&&<p>Trash is empty.</p>}{items.map(i=><div className="tool-row" key={i.id}>{i.title}<button onClick={async()=>{try{await chatApi.undo(i.id);setItems(old=>old.filter(c=>c.id!==i.id));await restored()}catch(e){fail(e.message)}}}>Restore</button></div>)}</>}
    {mode.kind==='preview'&&<><label className="setting-field">Page<select value={page} onChange={e=>setPage(Number(e.target.value))}>{pages.map((_,i)=><option key={i}>{i+1}</option>)}</select></label>{pdf&&<iframe title="Original PDF page" style={{width:'100%',height:'35vh',border:0}} src={'/api/chats/'+active+'/pdf/'+mode.documentId+'#page='+page}/>}<div style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{offset<0?content:<>{content.slice(0,offset)}<mark>{mode.excerpt}</mark>{content.slice(offset+mode.excerpt.length)}</>}</div></>}
  </dialog>
}
export const labels={
  Telugu:['కొత్త సంభాషణ','చాట్ సాధనాలు','సెట్టింగ్‌లు','ప్రొఫైల్','పంపు','తాత్కాలిక చాట్','చెత్తబుట్ట','ఇటీవలి','చరిత్ర','పిన్ చేసినవి','ఆర్కైవ్','ఏదైనా అడగండి…','పంపడం ఆపు'],
  Hindi:['नई बातचीत','चैट टूल','सेटिंग्स','प्रोफ़ाइल','भेजें','अस्थायी चैट','कूड़ेदान','हालिया','इतिहास','पिन किए गए','संग्रह','कुछ भी पूछें…','रोकें']
}
