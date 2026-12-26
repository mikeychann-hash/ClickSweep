import {mkdir,writeFile,mkdtemp,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {writeReport} from '../dist/output.js'
import {summarize} from '../dist/scan.js'
import {options} from '../dist/options.js'
const folder=await mkdtemp(join(tmpdir(),'ClickSweep benchmark '))
try{
 const report=summarize(options(['demo','--no-shots','--widths','812']),[{width:812,findings:[],skipped:0}],'benchmark')
 for(let i=0;i<300;i++){
   const path=join(folder,'run-'+i)
   await mkdir(path)
   await writeFile(join(path,'report.json'),JSON.stringify({...report,brief:'x'.repeat(24000)}))
 }
 const times=[]
 for(let i=0;i<6;i++){
   const start=performance.now()
   await writeReport(structuredClone(report),folder)
   if(i)times.push(Math.round(performance.now()-start))
 }
 console.log(times,'median ms',times.sort((a,b)=>a-b)[2])
}finally{await rm(folder,{recursive:true,force:true})}
