import { useEffect, useRef, useState } from 'react'
import { chatApi } from '../api.js'
import { fileData } from '../files.js'

export function Dictate({append,fail,disabled,language}) {
  const [phase,setPhase] = useState('')
  const capture = useRef(null)
  useEffect(()=>()=>{ capture.current?.close(); capture.current=null },[])
  async function record() {
    if (capture.current) return
    const session = {close(){}}
    capture.current=session
    setPhase('Starting…')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({audio:true})
      const stop = ()=>stream.getTracks().forEach(track=>track.stop())
      if (capture.current!==session) { stop(); return }
      session.close=stop
      const context = new AudioContext({sampleRate:16000})
      const source = context.createMediaStreamSource(stream)
      const node = context.createScriptProcessor(4096,1,1)
      const chunks=[]
      node.onaudioprocess=e=>chunks.push(e.inputBuffer.getChannelData(0).slice())
      source.connect(node);node.connect(context.destination)
      const timer=setTimeout(finish,29000)
      session.close=()=>{
        clearTimeout(timer);node.disconnect();source.disconnect();stop()
        if(context.state!=='closed') context.close()
      }
      session.finish=finish
      setPhase('Finish dictation')
      async function finish() {
        if (capture.current!==session || !session.finish) return
        session.finish=null
        session.close()
        setPhase('Transcribing…')
        try {
          const samples = new Float32Array(await new Blob(chunks).arrayBuffer()).slice(0,480000)
          if (!samples.length || samples.reduce((sum,x)=>sum+x*x,0)/samples.length<0.000004) throw new Error('No speech detected. Try speaking closer to your microphone.')
          const result = await chatApi.dictate(await fileData(new Blob([samples])),language)
          if (capture.current===session && result.text) append(result.text)
        } catch(e) { if (capture.current===session) fail(e.message) }
        finally { if (capture.current===session) { capture.current=null;setPhase('') } }
      }
    } catch { session.close();capture.current=null;setPhase('');fail('Allow microphone access in a supported browser to dictate.') }
  }
  return <button type="button" className="voice-tool" disabled={disabled || (!!phase && phase!=='Finish dictation')} onClick={()=>phase?capture.current?.finish?.():record()}>{phase||'Dictate'}</button>
}

export function Listen({text,fail}) {
  const [speaking,setSpeaking] = useState(false)
  const current = useRef(null)
  useEffect(()=>()=>{if(current.current) window.speechSynthesis?.cancel()},[])
  function play() {
    const synth = window.speechSynthesis
    if (speaking) {synth.cancel();setSpeaking(false);current.current=null;return}
    const voices=synth?.getVoices().filter(v=>v.localService)
    const voice=voices?.find(v=>v.lang.startsWith('en')) || voices?.[0]
    if (!voice) {fail('No offline speech voice available. Install a local system voice or retry.');return}
    synth.cancel()
    const phrase=new SpeechSynthesisUtterance(text)
    phrase.voice=voice
    phrase.onend=phrase.onerror=()=>{if(current.current===phrase){current.current=null;setSpeaking(false)}}
    current.current=phrase;setSpeaking(true);synth.speak(phrase)
  }
  return <button className="copy-reply" onClick={play}>{speaking?'Stop reading':'Listen'}</button>
}
