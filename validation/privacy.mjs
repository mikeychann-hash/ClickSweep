import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { engines,launch } from '../dist/browser.js'
import { options } from '../dist/options.js'
import { scan } from '../dist/scan.js'
import { renderHTML } from '../dist/output.js'

// Synthetic values only. Inspect the pixels in the actual exported screenshot.
const html='<!doctype html><style>body{margin:0}input,div{display:block;width:200px;height:40px;box-sizing:border-box;background:white}</style>'+
 '<input aria-label="Example" type="password" value="MASK_PASSWORD"><input aria-label="Query" id="q">'+
 '<div data-clicksweep-private>MASK_PRIVATE</div><input type="email" aria-label="Contact" value="MASK_EMAIL">'
const server=createServer((req,res)=>{res.setHeader('Content-Type','text/html');res.end(html)})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const dir=await mkdtemp(join(tmpdir(),'ClickSweep privacy '))
try{
  const flow=join(dir,'test.json')
  await writeFile(flow,JSON.stringify({name:'Form',steps:[{fill:'#q',value:'MASK_FILLED'}]}))
  for (const engine of engines) {
    const config=options(['http://127.0.0.1:'+server.address().port+'/?foo=MASK_QUERY#MASK_FRAGMENT',
      '--browser',engine,'--flow',flow,'--widths','500'])
    const report=await scan(config)
    const frame=report.samples[0]
    assert.ok(!frame.error && frame.shot,engine+' capture incomplete')
    assert.doesNotMatch(await renderHTML(report),/MASK_/)
    const b=await launch(engine)
    try{
      const p=await b.newPage()
      const samples=await p.evaluate(async url=>{
        const image=new Image()
        image.src=url
        await image.decode()
        const canvas=document.createElement('canvas')
        canvas.width=image.width
        canvas.height=image.height
        const ctx=canvas.getContext('2d')
        ctx.drawImage(image,0,0)
        return [20,60,100,140].map(y=>Array.from(ctx.getImageData(110,y,1,1).data.slice(0,3)))
      },frame.shot)
      for (const color of samples) assert.ok(color.every((c,i)=>Math.abs(c-[38,50,71][i])<10),engine+' mask mismatch')
      console.log(engine,'verified all four masks and redaction')
    }finally{await b.close()}
  }
}finally{
  server.close()
  await rm(dir,{recursive:true,force:true})
}
