import {chromium} from 'playwright-core'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import assert from 'node:assert/strict'

const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'shelf-photos-'))
const id=process.env.TEST_ARTICLE
if(id){
  assert.match(id,/^[a-f0-9]{32}$/)
  const source=path.join('文章库',id)
  fs.mkdirSync(path.join(tmp,id))
  for(const file of ['info.json','预览.html','初稿.md','编辑稿.md'])
    fs.copyFileSync(path.join(source,file),path.join(tmp,id,file))
  // Only reset the isolated fixture, even if the live draft has edits already.
  fs.copyFileSync(path.join(tmp,id,'初稿.md'),path.join(tmp,id,'编辑稿.md'))
  fs.mkdirSync(path.join(tmp,'images'))
  for(const file of fs.readdirSync(path.join(source,'images')))
    fs.copyFileSync(path.join(source,'images',file),path.join(tmp,'images',file))
}
console.log('Test data ready')
const child=spawn(process.execPath,['server.mjs'],{env:{...process.env,SHELF_PORT:'19780',SHELF_DIR:tmp}})
child.stderr.pipe(process.stderr)
let browser
try{
  await once(child.stdout,'data')
  browser=await chromium.launch({channel:process.env.TEST_BROWSER||'msedge',headless:true})
  const page=await browser.newPage({viewport:{width:1370,height:895}})
  page.on('pageerror',e=>console.error(e))
  page.setDefaultTimeout(8000)
  await page.goto('http://127.0.0.1:19780/')
  if(!id){
    await page.evaluate(async()=>{
      const pics=[]
      for(const w of [695,794]){
        const c=document.createElement('canvas')
        c.width=w;c.height=Math.round(w*1.414)
        const ctx=c.getContext('2d')
        ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height)
        ctx.fillStyle='#edbaba';ctx.fillRect(18,18,8,8)
        if(w===695){
          ctx.fillRect(450,450,35,30)
          ctx.fillStyle='#352020';ctx.fillRect(460,460,5,5)
          ctx.fillStyle='#f7ede5'
          ctx.fillRect(0,Math.round(c.height*.95),Math.round(w*.979),Math.round(c.height*.035))
        }
        ctx.fillStyle='#bbb';ctx.fillRect(w*.7,c.height*.966,60,10)
        ctx.fillStyle='#222';ctx.fillRect(w*.62,c.height*.966,10,9)
        pics.push((await api('image',await new Promise(ok=>c.toBlob(ok)))).src)
      }
      const draft=pics.map(src=>'![图片]('+src+')').join('\n\n')
      await api('create',{key:'watermark',account:'test',date:'',title:'图文测试',draft,images:2,
        preview:pics.map(src=>'<img src="'+src+'" style="width:210px">').join('')})
    })
    await page.reload()
  }
  const click=s=>page.locator(s).click()
  const ready=()=>page.waitForFunction(()=>document.querySelector('#wmCanvas').width>2)
  await page.waitForFunction(()=>document.querySelector('#draft').value.includes('images/'))
  const initial=await page.inputValue('#draft')
  await click('#watermark')
  await ready()
  if(!id){
    assert.equal(await page.inputValue('#wmMethod'),'repair')
    const stats=await page.evaluate(()=>{
      const read=id=>{
        const c=document.getElementById(id)
        return c.getContext('2d').getImageData(0,0,c.width,c.height).data
      }
      const a=read('wmBefore'),b=read('wmAfter')
      let repaired=0,damaged=0
      for(let i=0;i<a.length;i+=4){
        if(a[i]===187&&b[i]===247&&b[i+1]===237&&b[i+2]===229)repaired++
        if((a[i]===34||a[i]===247)&&b[i]!==a[i])damaged++
      }
      return {repaired,damaged}
    })
    assert.ok(stats.repaired>450,JSON.stringify(stats))
    assert.equal(stats.damaged,0)
  }
  const n=await page.locator('#wmPages button').count()
  assert.ok(n>=2)
  if(id){
    await click('#wmPages div:nth-child(6) button')
    await ready()
    await page.locator('#wm').screenshot({path:path.join(tmp,'panel.png')})
  }
  const r=await page.locator('#wmCanvas').boundingBox()
  await page.mouse.move(r.x+r.width*.3,r.y+r.height*.3)
  await page.mouse.down()
  await page.mouse.move(r.x+r.width*.6,r.y+r.height*.4)
  await page.mouse.up()
  assert.ok(await page.locator('#wmBefore').evaluate(c=>c.height>80))
  await click('#wmPreset')
  await click('#wmAll')
  const verifyPreview=async()=>{
    await page.waitForFunction(count=>{
      const images=[...document.querySelectorAll('#pageImages img')]
      return images.length===count&&images.every(i=>i.complete&&i.naturalWidth>0&&i.offsetHeight>0)
    },n)
    const refs=(await page.inputValue('#draft')).match(/images\/[a-f0-9]{32}\.png/g)
    const rendered=await page.locator('#pageImages img').evaluateAll(imgs=>imgs.map(i=>i.getAttribute('src').slice(1)))
    assert.deepEqual(rendered,refs)
    assert.ok(await page.locator('#pageImages img').first().evaluate(img=>{
      const bounds=img.parentNode.getBoundingClientRect(),first=img.getBoundingClientRect()
      return first.top>=bounds.top&&first.top<bounds.bottom&&first.width>0
    }))
    console.log('Preview loaded',rendered.length)
  }
  await click('#wmApply')
  await page.waitForSelector('#wm',{state:'hidden'})
  await verifyPreview()
  const articleDir=path.join(tmp,fs.readdirSync(tmp).find(name=>/^[0-9a-f]{32}$/.test(name)))
  const folders=()=>fs.readdirSync(articleDir).filter(name=>name.startsWith('去水印图片-'))
  assert.equal(folders().length,1)
  // Exercise the real export on click without opening Explorer in a test run.
  let requestedOpen=false
  await page.route('**/api/image-folder',async route=>{
    const data=route.request().postDataJSON()
    if(!data.open)return route.continue()
    requestedOpen=true
    const response=await route.fetch({postData:{...data,open:false}})
    await route.fulfill({response,json:{...await response.json(),opened:true}})
  })
  const openImages=async()=>{
    requestedOpen=false
    const done=page.waitForResponse(r=>r.url().endsWith('/api/image-folder'))
    await click('#imageFolder')
    const result=await (await done).json()
    assert.ok(requestedOpen)
    assert.ok(result.folder,result.error)
    const {draft,imageSources}=await page.evaluate(()=>({draft:current.draft,imageSources:current.imageSources}))
    const refs=draft.match(/images\/[a-f0-9]{32}\.\w+/g)
    const processed=refs.filter(src=>imageSources?.[src])
    const expectRefs=processed.length?processed:refs
    assert.equal(result.processed,!!processed.length)
    assert.equal(result.count,expectRefs.length)
    const names=expectRefs.map((src,i)=>String(i+1).padStart(2,'0')+path.extname(src))
    assert.deepEqual(fs.readdirSync(result.folder).sort(),[...names].sort())
    for(const [i,src] of expectRefs.entries()){
      assert.ok(fs.readFileSync(path.join(result.folder,names[i])).equals(fs.readFileSync(path.join(tmp,src))))
    }
    return result.folder
  }
  const allImages=await openImages()
  assert.equal(allImages,path.join(articleDir,folders()[0]))
  assert.equal(await openImages(),allImages)
  const countChanges=async()=>await page.evaluate(async()=>{
    const orig=[...current.initial.matchAll(mdImage)].map(m=>m[2])
    const after=[...current.draft.matchAll(mdImage)].map(m=>m[2])
    async function pixels(src){
      const img=new Image()
      img.src='/'+src
      await img.decode()
      const c=document.createElement('canvas')
      const w=c.width=img.width,h=c.height=img.height
      const ctx=c.getContext('2d')
      ctx.drawImage(img,0,0)
      return {w,h,data:ctx.getImageData(0,0,w,h).data}
    }
    const result=[]
    for(let i=0;i<orig.length;i++){
      const {w,h,data}=await pixels(orig[i]),b=await pixels(after[i])
      if(w!==b.w||h!==b.h)throw Error('尺寸变化')
      let changes=0,dark=0,outside=0,remaining=0
      for(let j=0;j<data.length;j+=4){
        const x=(j/4)%w,y=Math.floor(j/4/w)
        const inside=x>=Math.round(.572*w)&&x<Math.round(.979*w)&&y>=Math.round(.96*h)&&y<Math.round(.986*h)
        if(inside&&b.data[j]<251)remaining++
        if(b.data[j]===data[j]&&b.data[j+1]===data[j+1]&&b.data[j+2]===data[j+2])continue
        if(!inside)outside++
        if(Math.min(data[j],data[j+1],data[j+2])<145)dark++
        changes++
      }
      result.push({changes,outside,dark,remaining})
    }
    return result
  })
  const changes=await countChanges()
  console.log(changes)
  for(const p of changes){
    assert.equal(p.outside,0)
    assert.equal(p.dark,0)
    assert.ok(p.changes>100)
  }
  if(!id)assert.equal(await page.locator('#pageImages img').first().evaluate(n=>n.offsetWidth),210)
  await click('#undo')
  assert.equal(await page.inputValue('#draft'),initial)
  await page.waitForFunction(()=>document.querySelector('#saved').textContent.includes('已保存'))
  await click('#view')
  await verifyPreview()
  assert.match(path.basename(await openImages()),/^编辑稿图片-/)
  await click('#watermark')
  await ready()
  await click('#wmPages div:nth-child(2) button')
  await ready()
  await click('#wmApply')
  await page.waitForSelector('#wm',{state:'hidden'})
  await verifyPreview()
  await page.reload()
  await page.waitForFunction(()=>document.querySelector('#draft').value.includes('images/'))
  const newDraft=await page.inputValue('#draft')
  assert.notEqual(initial,newDraft)
  await click('#view')
  await verifyPreview()
  assert.equal(newDraft.split('\n').filter((s,i)=>s!==initial.split('\n')[i]).length,1)
  const partial=await openImages()
  assert.deepEqual(fs.readdirSync(partial),['01.png'])
  assert.ok(fs.readFileSync(path.join(partial,'01.png')).equals(fs.readFileSync(path.join(allImages,'02.png'))))
  await click('#watermark')
  await ready()
  await click('#wmAll')
  await click('#wmRestore')
  await page.waitForSelector('#wm',{state:'hidden'})
  await verifyPreview()
  assert.equal(await page.inputValue('#draft'),initial)
  if(!id){
    await click('#watermark')
    await ready()
    await page.selectOption('#wmMethod','red')
    await click('#wmAll')
    const samples=await page.locator('#wmCanvas').evaluate(canvas=>{
      const ctx=canvas.getContext('2d')
      return [[455,455],[462,462],[20,20]].map(([x,y])=>Array.from(ctx.getImageData(x,y,1,1).data))
    })
    assert.deepEqual(samples[0],[255,255,255,255])
    assert.ok(samples[1][0]<60)
    assert.deepEqual(samples[2],[237,186,186,255])
    await click('#wmApply')
    await page.waitForSelector('#wm',{state:'hidden'})
    const rows=(await page.inputValue('#draft')).split('\n')
    assert.notEqual(rows[0],initial.split('\n')[0])
    assert.equal(rows[2],initial.split('\n')[2])
  }
  console.log('PASS')
}finally{
  await browser?.close()
  if(child.exitCode===null){
    const stopped=once(child,'exit')
    child.kill()
    await stopped
  }
  fs.rmSync(tmp,{recursive:true,force:true})
}
