import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { mkdirSync, existsSync, renameSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const root = fileURLToPath(new URL('../.tools/local-ai/features/', import.meta.url))
const hashes = JSON.parse(readFileSync(new URL('./feature-hashes.json',import.meta.url),'utf8'))
function verified(file,key) {
  return existsSync(file) && createHash('sha256').update(readFileSync(file)).digest('hex') === hashes[key]
}
const common = ['config.json','tokenizer.json','tokenizer_config.json']
const packages = {
  'Xenova/all-MiniLM-L6-v2': [...common,'onnx/model_quantized.onnx'],
  'Xenova/whisper-tiny': [...common,'preprocessor_config.json','generation_config.json','onnx/encoder_model_quantized.onnx','onnx/decoder_model_merged_quantized.onnx'],
  'Xenova/whisper-tiny.en': [...common,'preprocessor_config.json','generation_config.json','onnx/encoder_model_quantized.onnx','onnx/decoder_model_merged_quantized.onnx'],
  'ggml-org/SmolVLM-256M-Instruct-GGUF': ['SmolVLM-256M-Instruct-Q8_0.gguf','mmproj-SmolVLM-256M-Instruct-Q8_0.gguf']
}
for (const [repo, files] of Object.entries(packages)) {
  for (const name of files) {
    const target = path.join(root,repo,name)
    const key = repo + '/' + name
    if (verified(target,key)) continue
    mkdirSync(path.dirname(target),{recursive:true})
    console.log('Installing', repo, name)
    try {
      execFileSync('curl.exe',['-fsSL','--retry','2','--max-time','240','-o',target+'.partial','https://huggingface.co/'+repo+'/resolve/main/'+name],{stdio:'inherit'})
      if (!verified(target+'.partial',key)) throw new Error('Checksum mismatch for '+key)
      renameSync(target+'.partial',target)
    } catch (error) { console.error(error.message); process.exitCode = 1 }
  }
}
