import { watch, statSync } from 'node:fs'
import { basename, dirname, relative, resolve, isAbsolute, sep } from 'node:path'

function inside(root:string,path:string) {
  const rel=relative(root,path)
  return !isAbsolute(rel) && rel!=='..' && !rel.startsWith('..'+sep)
}

// Watch a file's parent so atomic save-and-rename edits are picked up as well.
// Run at most one scan at a time. Coalesce additional edits into a trailing scan.
export async function watchChanges(path:string, out:string, run:()=>Promise<number>, signal:AbortSignal) {
  path=resolve(path)
  out=resolve(out)
  const directory=statSync(path).isDirectory()
  if (inside(out,path)) throw new Error('Watch source files outside the output directory.')
  const parent=directory?path:dirname(path)
  let pending=true,busy=false,closed=false,last=0
  let timer:NodeJS.Timeout|undefined
  return new Promise<number>((done,fail)=>{
    const watcher=watch(parent,{recursive:directory},(_,filename)=>{
      if (closed || !filename) return
      const changed=resolve(parent,filename)
      if (!directory && basename(changed)!==basename(path)) return
      if (inside(out,changed) || filename.split(sep).some(x=>x==='node_modules'||x==='.git'||x.endsWith('~'))) return
      clearTimeout(timer)
      timer=setTimeout(()=>{pending=true;void drain()},350)
    })
    const close=()=>{closed=true; watcher.close(); clearTimeout(timer); signal.removeEventListener('abort',stop)}
    const stop=()=>{close();if(!busy)done(last)}
    watcher.on('error',error=>{close();fail(error)})
    signal.addEventListener('abort',stop,{once:true})
    async function drain(){
      if (busy||closed) return
      busy=true
      try {
        while(pending&&!closed) {
          pending=false
          last=await run()
        }
      } catch(error){close();fail(error)}
      finally {busy=false;if(closed)done(last)}
    }
    if (signal.aborted) stop()
    else void drain()
  })
}
