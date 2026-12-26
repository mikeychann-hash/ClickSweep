import { options } from './options.js'
import { readFileSync, statSync, writeFileSync } from 'node:fs'

export type Project={
  version:1, target:string, browser:string, widths:string, height:number, flow:string,
  watch:string, explore:boolean, fixed:boolean, discover:boolean, shots:boolean, dark:boolean
}
export function validate(p:Project) {
  if(!p || p.version!==1 || ![p.target,p.browser,p.widths,p.flow,p.watch].every(v=>typeof v==='string' && !/[\x00-\x1f]/.test(v)) ||
    ![p.fixed,p.explore,p.discover,p.shots,p.dark].every(v=>typeof v==='boolean') || !Number.isInteger(p.height))
    throw Error('Select a ClickSweep project file.')
  if(/^https?:/i.test(p.target) && /[?#]/.test(p.target)) throw Error('Remove URL query strings and fragments before saving a project.')
  const args=['--browser',p.browser,'--height',String(p.height)]
  if(p.widths) args.push(p.widths.includes(':')?'--range':'--widths',p.widths)
  if(p.flow) args.push('--flow',p.flow)
  if(p.explore) args.push('--explore')
  if(p.fixed) args.push('--fixed')
  if(p.watch) {
    args.push('--watch',p.watch)
    if(p.flow) args.push('--repeat-flow')
  }
  options([...args,'--',p.target])
  return p
}
export function loadProject(file:string) {
  if(statSync(file).size>65536) throw Error('Project exceeds 64 KiB.')
  return validate(JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,'')))
}
export function saveProject(file:string,p:Project) {
  if(!/\.json$/i.test(file)) throw Error('Choose a new .json file.')
  const data=JSON.stringify(validate(p),null,2)+'\n'
  if(Buffer.byteLength(data)>65536) throw Error('Project exceeds 64 KiB.')
  writeFileSync(file,data,{flag:'wx',mode:0o600})
}

if(process.argv[1] && (await import('node:path')).resolve(process.argv[1])===(await import('node:url')).fileURLToPath(import.meta.url)) {
  try {
    const [action,file]=process.argv.slice(2)
    if(action==='save') saveProject(file,JSON.parse(readFileSync(0,'utf8').replace(/^\uFEFF/,'')))
    else if(action==='open') console.log(JSON.stringify(loadProject(file)))
    else throw Error('Expected save or open.')
  } catch(error) {
    console.error(error instanceof Error?error.message:'Project error.')
    process.exitCode=2
  }
}
