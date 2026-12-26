import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {options,presets} from '../dist/options.js'
import {loadProject,saveProject,validate} from '../dist/project.js'

test('viewport presets set both dimensions and reject conflicting overrides',()=>{
  for(const [name,[w,h]] of Object.entries(presets)) {
    const opts=options(['demo','--preset',name])
    assert.deepEqual(opts.widths,[w]);assert.equal(opts.height,h)
  }
  for(const flags of [['--preset','constructor'],['--preset','phone','--height','800'],['--preset','tablet','--range','390:391']])
    assert.throws(()=>options(['demo',...flags]))
})
test('projects round-trip, reject invalid input and protect existing files',()=>{
  const dir=mkdtempSync(join(tmpdir(),'ClickSweep projects '))
  try {
    const file=join(dir,'my scan.json')
    const p={version:1,target:'demo',browser:'all',widths:'390',height:844,watch:'',flow:'',explore:false,fixed:true,discover:true,dark:false,shots:true}
    saveProject(file,p)
    assert.deepEqual(loadProject(file),p)
    assert.throws(()=>saveProject(file,p))
    for(const changes of [{target:'https://localhost/?token=test'},{target:'https://other.test'},{height:20},{shots:'yes'},{browser:'x'}])
      assert.throws(()=>validate({...p,...changes}))
  } finally {rmSync(dir,{recursive:true,force:true})}
})
