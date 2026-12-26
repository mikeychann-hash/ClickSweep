import { launch, routeLocal } from '../dist/browser.js'
import { explore } from '../dist/explore.js'
import { replay } from '../dist/flow.js'
import { detect } from '../dist/detect.js'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
const boot=`<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Bootstrap FAQ</title><link rel="stylesheet" href="/bootstrap.css"><body>
<main class="container py-4">
<h1 class="mb-3">Help center</h1>
<ul class="nav nav-tabs" role="tablist">
<li class="nav-item" role="presentation"><button class="nav-link active" id="faq-tab" data-bs-toggle="tab" data-bs-target="#faq-panel" type="button" role="tab" aria-controls="faq-panel" aria-selected="true">FAQ</button></li>
<li class="nav-item" role="presentation"><button class="nav-link" id="contact-tab" data-bs-toggle="tab" data-bs-target="#contact-panel" type="button" role="tab" aria-controls="contact-panel" aria-selected="false">Contact</button></li></ul>
<section class="tab-content py-3">
<div class="tab-pane fade show active" id="faq-panel" role="tabpanel" aria-labelledby="faq-tab">
<div class="accordion" id="faq">
<div class="accordion-item"><h2 class="accordion-header"><button id="question" type="button" class="accordion-button collapsed" data-bs-toggle="collapse" data-bs-target="#answer" aria-expanded="false" aria-controls="answer">What is the expected delivery time?</button></h2>
<div id="answer" class="accordion-collapse collapse" data-bs-parent="#faq"><div class="accordion-body">Standard parcels arrive in 2–3 business days.</div></div></div></div></div>
<div class="tab-pane fade" id="contact-panel" role="tabpanel" aria-labelledby="contact-tab"><p>Chat is available during service hours.</p></div></section>
</main><script src="/bootstrap.js"></script></body></html>`
const docs=`<!doctype html><html lang="en">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta charset="UTF-8"><title>Sample API</title><link rel="stylesheet" href="/swagger-ui.css">
<body><div id="swagger-ui"></div><script src="/swagger-ui.js"></script><script>
SwaggerUIBundle({dom_id:'#swagger-ui', validatorUrl:null, supportedSubmitMethods:[], deepLinking:false, spec:{openapi:'3.0.3',info:{title:'Books API',description:'Local public library',version:'1.0.0'}, servers:[{url:location.origin}],tags:[{name:'Books'}],paths:{'/books':{get:{tags:['Books'],summary:'List books',operationId:'listBooks',responses:{200:{description:'List of books',content:{'application/json':{schema:{type:'array',items:{type:'string'}}}}}}}}}}})
</script></body></html>`
const assets={
  '/bootstrap.html':boot,'/docs.html':docs,
  '/bootstrap.css':'bootstrap/dist/css/bootstrap.min.css','/bootstrap.js':'bootstrap/dist/js/bootstrap.bundle.min.js',
  '/swagger-ui.css':'swagger-ui-dist/swagger-ui.css','/swagger-ui.js':'swagger-ui-dist/swagger-ui-bundle.js'
}
const files=Object.fromEntries(Object.entries(assets).map(([k,v])=>[k,k.endsWith('html')?v:readFileSync(new URL('./node_modules/'+v,import.meta.url))]))
const requests=[]
const server=createServer((req,res)=>{
  requests.push([req.method,req.url])
  if(!Object.hasOwn(files,req.url)) {res.writeHead(404);res.end();return}
  const type=req.url.endsWith('.html')?'text/html':req.url.endsWith('.js')?'text/javascript':'text/css'
  res.writeHead(200,{'Content-Type':type+'; charset=utf-8','Content-Security-Policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'"})
  res.end(files[req.url])
})
server.listen(0,'127.0.0.1');await once(server,'listening')
const base='http://127.0.0.1:'+server.address().port+'/'
const snapshots=[], errors=[], engines={}
async function capture(page,state,details){
  const issues=await page.evaluate(detect)
  const shot=await page.screenshot({type:'jpeg',quality:75})
  assert.ok(shot.length>800)
  snapshots.push({...details,state,issues,shot:shot.length})
  console.log(details.engine,details.width,details.app,state,issues.map(f=>f.rule+':'+f.selector).join(',').slice(0,265))
}
for(const engine of (process.env.ENGINES||'chromium,firefox,webkit').split(',')) {
 let b
 try{
  b=await launch(engine)
  engines[engine]=b.version()
  for (const width of [375,768,1280]) for (const app of ['bootstrap','docs']) {
    const ctx=await b.newContext({viewport:{width,height:840},reducedMotion:'reduce',serviceWorkers:'block'})
    const stats=await routeLocal(ctx,base+app+'.html')
    const page=await ctx.newPage()
    page.on('pageerror',err=>errors.push({engine,width,app,error:err.message}))
    page.setDefaultTimeout(7000)
    page.on('request',req=>{if(!req.url().startsWith(base) && !req.url().startsWith('data:'))errors.push({engine,width,app,error:'nonlocal request'})})
    try {
      const details={width,engine,app}
      const url=base+app+'.html'
      await page.goto(url)
      const ready=app==='bootstrap'?'#question':'.opblock-summary-control'
      await page.waitForSelector(ready)
      const plans=await explore(page,5000)
      if(width===375) console.log('Plans',engine,app,JSON.stringify(plans).slice(0,600))
      await capture(page,'initial',{...details,plans})
      if (app==='bootstrap') {
        for (const [trigger,panel] of [['question','#answer.show'],['contact-tab','#contact-panel.show.active']]) {
          await page.goto(url)
          const journey=plans.find(x=>x.steps[0].click.includes(trigger))
          assert.ok(journey,'No plan for '+trigger)
          await replay(page,journey,5000)
          await page.waitForSelector(panel)
          await capture(page,trigger,details)
        }
      } else {
        const match=plans.find(x=>x.steps[0].click.includes('opblock-summary')||x.steps[0].click==='button[aria-expanded="false"]')
        const steps=match?.steps??[{click:'.opblock-summary-control'}]
        await replay(page,{name:'Open endpoint',steps},5000)
        await page.waitForSelector('.opblock.is-open .responses-wrapper')
        assert.ok((await page.innerText('.responses-wrapper')).includes('200'))
        await capture(page,'expanded',{...details,by:match?'auto':'flow'})
      }
      assert.equal(stats.skipped,0)
    } catch(e){errors.push({engine,width,app,error:e.message.slice(0,350)});console.log('ERROR',engine,app,width,e.message.slice(0,350))}
    finally{await ctx.close()}
  }
 }catch(e){errors.push({engine,error:e.message.slice(0,250)});console.log('ERROR',engine,e.message.slice(0,250))}
 finally{await b?.close()}
}
server.close()
const distinct=[...new Set(requests.map(x=>x.join(' ')))]
console.log('RESULT',snapshots.length,JSON.stringify(engines),JSON.stringify(errors).slice(0,1000),distinct)
assert.deepEqual(errors,[])
assert.equal(snapshots.length,Object.keys(engines).length*15)
for(const f of snapshots){
  if(f.app==='bootstrap') assert.equal(f.issues.length,0)
  else assert.equal(f.issues.filter(i=>i.rule==='contrast').length,2)
}
