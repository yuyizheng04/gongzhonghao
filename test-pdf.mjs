import {chromium} from 'playwright-core'
import {PDFDocument} from 'pdf-lib'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import assert from 'node:assert/strict'

const store=fs.mkdtempSync(path.join(os.tmpdir(),'shelf-pdf-'))
const child=spawn(process.execPath,['server.mjs'],{env:{...process.env,SHELF_PORT:'19781',SHELF_DIR:store}})
let browser
try{
  await once(child.stdout,'data')
  browser=await chromium.launch({channel:'msedge'})
  const p=await browser.newPage()
  p.setDefaultTimeout(10000)
  p.on('pageerror',e=>console.error(e))
  p.on('console',m=>{if(m.type()==='error')console.error(m.text().slice(0,200))})
  const file=async(name,html,landscape=false)=>{
    await p.setContent('<meta charset="utf-8"><style>body{padding:30px;font:32px Microsoft YaHei}</style>'+html)
    return {name,mimeType:'application/pdf',buffer:await p.pdf({format:'A4',landscape})}
  }
  const a=await file('中文试卷.pdf','<h2>技术试卷 · 第一页</h2>1. 计算 12 × 3 = ____<h2 style="break-before:page">第二页</h2>答案 36')
  const b=await file('横版.pdf','<h2>横版附录</h2>',true)
  await p.goto('http://127.0.0.1:19781/')
  const choose=async files=>{
    await p.click('header .pdfOpen')
    await p.setInputFiles('#pdfFiles',files)
  }
  const run=async()=>{
    await p.click('#pdfStart')
    await p.waitForSelector('#pdfStop',{state:'hidden'})
    console.log(await p.textContent('#pdfProgress'))
  }
  await choose([a,{...a,name:'坏文件.pdf',buffer:Buffer.from('bad')},b])
  await p.selectOption('#pdfMode','each')
  await run()
  assert.match(await p.textContent('#pdfProgress'),/坏文件/)
  assert.equal(await p.locator('#pdfList .row').count(),1)
  await p.click('#pdfClear')
  await p.click('#pdfDialog .close')
  assert.equal(await p.locator('nav button').count(),2)
  assert.equal(await p.textContent('#title'),'中文试卷')
  const checkPages=async n=>p.waitForFunction(n=>{
    const imgs=[...document.querySelectorAll('#pageImages img')]
    return imgs.length===n&&imgs.every(i=>i.naturalWidth)
  },n)
  await checkPages(2)
  const id=await p.evaluate(()=>current.id)
  assert.deepEqual(fs.readFileSync(path.join(store,id,'原文.pdf')),a.buffer)
  const before=await p.inputValue('#draft')
  if(process.env.PDF_CHECK)await p.screenshot({path:process.env.PDF_CHECK})
  await choose([a])
  await run()
  assert.match(await p.textContent('#pdfProgress'),/重复 1/)
  await choose([a,b])
  assert.equal(await p.inputValue('#pdfMode'),'merge')
  assert.equal(await p.textContent('#pdfStart'),'合并为一个页面')
  await p.locator('#pdfList .row').last().getByText('上移').click()
  await p.fill('#pdfTitle','合订本')
  await run()
  await checkPages(3)
  assert.equal(await p.textContent('#title'),'合订本')
  assert.ok((await p.inputValue('#draft')).includes(before.match(/images\/\w+.jpg/)[0]))
  assert.ok(await p.locator('#pageImages img').first().evaluate(i=>i.naturalWidth>i.naturalHeight))
  const merged=await p.evaluate(()=>current.id)
  assert.deepEqual(fs.readFileSync(path.join(store,merged,'原文-1.pdf')),b.buffer)
  await p.reload()
  await checkPages(3)
  assert.equal(await p.locator('nav button').count(),3)
  const exportPdf=async(size,only=false)=>{
    await p.click('#exportPdf')
    await p.selectOption('#pdfSize',size)
    if(only)await p.check('#pdfOnly')
    const download=p.waitForEvent('download')
    await p.click('#pdfDownload')
    const file=await download
    assert.equal(file.suggestedFilename(),'合订本.pdf')
    const pdf=await PDFDocument.load(fs.readFileSync(await file.path()))
    assert.equal(pdf.getTitle(),'合订本')
    return pdf.getPages().map(page=>[Math.round(page.getWidth()),Math.round(page.getHeight())])
  }
  assert.deepEqual(await exportPdf('a4'),[[842,595],[595,842],[595,842]])
  const sizes=await p.locator('#pageImages img').evaluateAll(imgs=>imgs.map(i=>[i.naturalWidth,i.naturalHeight].map(v=>Math.round(v*.75))))
  assert.deepEqual(await exportPdf('original'),sizes)
  await p.click('#watermark')
  await p.waitForFunction(()=>document.querySelector('#wmCanvas').width>2)
  await p.selectOption('#wmMethod','white')
  await p.click('#wmApply')
  await p.waitForSelector('#wm',{state:'hidden'})
  assert.deepEqual(await exportPdf('a4',true),[[842,595]])
  assert.deepEqual(await exportPdf('a4'),[[842,595],[595,842],[595,842]])
  await p.click('#edit')
  await p.fill('#draft','没有图片')
  await p.click('#exportPdf')
  assert.ok(await p.isDisabled('#pdfDownload'))
  console.log('PDF PASS')
}finally{
  await browser?.close()
  if(child.exitCode===null){const ended=once(child,'exit');child.kill();await ended}
  fs.rmSync(store,{recursive:true,force:true})
}
