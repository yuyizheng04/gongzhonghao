import {chromium} from 'playwright-core'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import {signature,samePicture} from './nice-image.mjs'
{
  const base=sharp({create:{width:512,height:384,channels:3,background:'#f7ede5'}})
  const patch=await sharp({create:{width:40,height:16,channels:3,background:'#222'}}).png().toBuffer()
  const png=await base.clone().composite([{input:patch,left:32,top:32}]).png().toBuffer()
  const jpg=await sharp(png).jpeg({quality:85}).toBuffer()
  const edited=await sharp(png).composite([{input:patch,left:400,top:320}]).png().toBuffer()
  const uploaded=await signature(jpg)
  assert.ok(samePicture(await signature(png),uploaded))
  assert.ok(!samePicture(await signature(edited),uploaded))
}
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'shelf-test-'))
const dir=path.join(tmp,'本地资料')
fs.mkdirSync(path.join(dir,'图片'),{recursive:true})
fs.writeFileSync(path.join(dir,'图片','配图.png'),Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64'))
const html='<title>非门的工作原理</title><span id="js_name">电子笔记</span><span id="publish_time">2026年12月17日</span><div id="js_content"><section style="color:#12634f"><h2>非门</h2><p>输入低电平</p><img src="图片/配图.png" onerror="alert(1)"><p>点击关注公众号</p><script>alert(1)</script></section></div>'
fs.writeFileSync(path.join(dir,'非门.html'),html)
fs.writeFileSync(path.join(dir,'非门.md'),'## 非门\n\n编辑测试\n\n![图](图片/配图.png)\n\n点击关注公众号')
const codeLines=['a = [1, 2]','head = 0','','    if a[0] < 5:','        print(head)']
const wechat='<ul>'+'<li></li>'.repeat(5)+'</ul><pre><code><span>a = [1, 2]</span></code><code>head&nbsp;= 0</code><code><br></code><code>&nbsp; &nbsp; if a[0] &lt; 5:</code><code>        print(head)</code></pre>'
const framed='<section style="background-color:#7baca3;padding:10px"><section style="background-color:white;padding:10px"><section style="border-top:10px dashed #7baca3"></section><p>单向导电</p>'+wechat+'</section></section>'
const heading='<section><section><span style="background-image:linear-gradient(red,blue);background-clip:text">01</span></section><section style="display:flex"><strong>问题分析</strong></section></section>'
const question='<section style="display:flex"><section><span style="background-color:#f18085;border-radius:50%;height:39px">Q1</span></section><section style="background-color:#f4f6f7;border-radius:8px;margin:6px 0 0 -17px"><strong style="color:#4f678b">为什么？</strong></section></section>'
const note='<section style="display:flex"><section style="flex:1;background-color:#fafafa;border-radius:10px"><section style="padding:12px"><p>注意一</p><p>注意二</p></section></section><section style="align-self:flex-end"><section style="width:20px"><img alt="装饰" src="图片/配图.png"></section></section></section>'
const centered='<section style="text-align:center"><img alt="动图" src="图片/配图.png" style="width:141px"></section>'
fs.writeFileSync(path.join(dir,'二极管.html'),'<title>二极管</title>'+framed+'<p>框外文字</p>'+heading+question+'<p>这里<span style="font-weight:700">需要加粗</span>。</p>'+note+centered)
fs.writeFileSync(path.join(dir,'文章.md'),'# 仅有 Markdown\n\n正文')
fs.mkdirSync(path.join(dir,'node_modules','tool'),{recursive:true})
fs.writeFileSync(path.join(dir,'node_modules','tool','README.md'),'# 应当忽略')
fs.writeFileSync(path.join(dir,'验证.html'),'<p>当前环境异常，完成验证后即可继续访问。</p>')
const child=spawn(process.execPath,['server.mjs'],{env:{...process.env,SHELF_PORT:'19776',SHELF_DIR:path.join(tmp,'store')}})
let browser
try{
  await once(child.stdout,'data')
  browser=await chromium.launch({channel:'msedge',headless:true})
  const page=await browser.newPage({permissions:['clipboard-read','clipboard-write'],viewport:{width:1320,height:800}})
  page.setDefaultTimeout(4500)
  page.on('pageerror',e=>console.error('page error',e))
  page.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,160))})
  await page.addInitScript(()=>{
    let items,plain
    Object.defineProperty(navigator,'clipboard',{value:{
      write:async list=>{items=list},read:async()=>items,
      writeText:async text=>{plain=text},readText:async()=>plain
    }})
  })
  await page.goto('http://127.0.0.1:19776/')
  const click=s=>page.locator(s).first().click()
  const imp=async()=>{
    await click('.import')
    await page.setInputFiles('#dir',dir)
    await page.waitForFunction(()=>document.querySelector('#progress').textContent.includes('新增'))
    const result=await page.innerText('#progress')
    console.log(result)
    await click('#importer .close')
    return result
  }
  assert.match(await imp(),/新增 3 篇.*失败 1 篇/)
  const layout=await page.evaluate(()=>{
    const preview='<h1><span>正文<span style="color:blue;font-weight:bold">重点</span></span></h1><h1><span><br></span></h1><h2><span style="color:red">小标题</span></h2>'
    const draft='# 修改后重点\n\n#   \n\n## 小标题'
    return [false,true].map(isDraft=>{
      const root=articleBody(isDraft,{preview,draft,initial:draft}).t.content
      return [root.querySelector('h1').textContent,root.querySelector('h1').style.margin,
        !!root.querySelector('h1 br'),root.querySelector('span[style*="blue"]').style.fontWeight,
        root.querySelector('h2 span').style.color]
    })
  })
  assert.deepEqual(layout,[['正文重点','0px',true,'bold','red'],['修改后重点','0px',true,'bold','red']])
  const nice=await page.evaluate(()=>{
    const preview='<h1><span>正文<span style="color:blue;font-weight:bold">重点</span></span></h1><h1><span><br></span></h1><h2><span style="color:red">小标题</span></h2>'
    const src='images/'+'a'.repeat(32)+'.png'
    const draft='# 修改后重点\n\n#   \n\n## 小标题\n\n![图]('+src+')'
    const hosted={[src]:'https://files.mdnice.com/user/123/table.jpg'}
    const {text}=niceDraft({preview,draft,initial:draft,hosted})
    const root=safeBody(marked.parse(text)).content
    return [root.querySelectorAll('h1,h2').length,root.querySelector('p').textContent,
      !!root.querySelector('p br'),root.querySelector('p span').style.color,
      root.querySelector('img').getAttribute('src'),niceSource({preview:'<h1>真标题</h1>',draft:'# 真标题'})]
  })
  assert.deepEqual(nice,[0,'修改后重点',true,'blue','https://files.mdnice.com/user/123/table.jpg','# 真标题'])
  const highlight=await page.evaluate(()=>{
    const preview='<h1><span>正文</span></h1><h1><span><br></span></h1><p style="text-align:center"><span style="background-color:white;color:black"><span><span style="background-color:#fffb00">末句</span></span></span></p>'
    const draft='# 正文\n\n末句'
    const article={preview,draft,initial:draft}
    return [articleBody(true,article).t,safeBody(marked.parse(niceSource(article)))].map(t=>{
      const p=t.content.querySelector('section > p:last-child')
      return [p.style.textAlign,p.querySelector('span').style.backgroundColor,p.textContent]
    })
  })
  for(const result of highlight)assert.deepEqual(result,['center','rgb(255, 251, 0)','末句'])
  await page.locator('nav button').filter({hasText:'二极管'}).click()
  await page.waitForFunction(()=>document.querySelector('#draft').value.includes('单向导电'))
  assert.ok((await page.inputValue('#draft')).includes(codeLines.join('\n')))
  await page.fill('#draft',(await page.inputValue('#draft')).replace('注意二','注意事项有改动'))
  await page.fill('#draft',(await page.inputValue('#draft'))+'\n\n[试题下载](https://example.org/exam)')
  await click('#view')
  await page.context().route('https://example.org/exam',route=>route.fulfill({body:'exam',contentType:'text/html'}))
  const opened=page.context().waitForEvent('page',{timeout:5000})
  await page.locator('#render').getByText('试题下载').click()
  const tab=await opened
  await tab.waitForURL('https://example.org/exam')
  assert.equal(await tab.evaluate(()=>window.opener),null)
  await tab.close()
  await click('#edit')
  await page.fill('#draft',(await page.inputValue('#draft'))+'\n\n下载链接：111')
  await click('#view')
  await page.locator('#render').getByText('下载链接：111').waitFor()
  await page.waitForFunction(()=>document.querySelector('#saved').textContent==='已保存到本机')
  await click('#edit')
  await click('#view')
  await page.locator('#render').getByText('下载链接：111').waitFor()
  for(const id of ['#original','#render']){
    const frame=id==='#original'?page.frameLocator(id):page.locator(id)
    assert.equal((await frame.locator('pre code').textContent()).trimEnd(),codeLines.join('\n'))
    assert.equal(await frame.locator('li').count(),0)
  }
  const rendered=page.locator('#render')
  const callout=rendered.locator('#previewBody > section').filter({hasText:'注意事项有改动'})
  assert.equal(await callout.locator('img').evaluate(n=>n.offsetWidth),20)
  assert.ok(await callout.evaluate(n=>{
    const box=n.getBoundingClientRect(),icon=n.querySelector('img').getBoundingClientRect()
    return Math.abs(box.bottom-icon.bottom)<1&&box.right-icon.right<12
  }))
  assert.equal(await rendered.locator('img[alt="动图"]').evaluate(n=>n.offsetWidth),141)
  await click('#copy')
  const copied=await page.evaluate(()=>navigator.clipboard.readText())
  assert.match(copied,/width: 20px/)
  assert.match(copied,/注意事项有改动/)
  await page.evaluate(()=>{document.querySelector('#toast').textContent=''})
  const box=rendered.locator('#previewBody > section').filter({hasText:'单向导电'})
  assert.equal(await rendered.getByText('需要加粗',{exact:true}).evaluate(n=>n.tagName),'STRONG')
  assert.equal(await rendered.getByText('Q1',{exact:true}).evaluate(n=>getComputedStyle(n).backgroundColor),'rgb(241, 128, 133)')
  assert.equal(await rendered.getByText('为什么？',{exact:true}).evaluate(n=>getComputedStyle(n).color),'rgb(79, 103, 139)')
  assert.equal(await rendered.getByText('01',{exact:true}).evaluate(n=>getComputedStyle(n).backgroundClip),'text')
  assert.equal(await box.evaluate(n=>getComputedStyle(n).borderLeft),'10px solid rgb(123, 172, 163)')
  assert.equal(await box.locator('section').evaluate(n=>getComputedStyle(n).borderTopStyle),'dashed')
  assert.ok(!(await box.textContent()).includes('框外文字'))
  await click('#formatted')
  await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('已复制'))
  const output=await page.evaluate(async()=>await (await (await navigator.clipboard.read())[0].getType('text/html')).text())
  assert.match(output,/10px solid rgb\(123, 172, 163\)/)
  assert.match(output,/10px dashed rgb\(123, 172, 163\)/)
  assert.match(output,/background-color:\s*rgb\(241, 128, 133\)/)
  assert.match(output,/<strong>需要加粗<\/strong>/)
  assert.match(output,/width: 20px/)
  assert.match(output,/注意事项有改动/)
  await page.evaluate(()=>{document.querySelector('#toast').textContent=''})
  await page.getByText('非门的工作原理',{exact:true}).first().click()
  await page.waitForFunction(()=>document.querySelector('#draft').value.includes('编辑测试'))
  assert.match(await page.inputValue('#draft'),/images\//)
  const store=path.join(tmp,'store')
  const folder=fs.readdirSync(store).filter(x=>x!=='images').find(x=>fs.existsSync(path.join(store,x,'原文.md'))&&fs.existsSync(path.join(store,x,'原文.html')))
  assert.ok(folder)
  const localFile=path.join(store,folder,'预览.html')
  await click('#nice')
  await click('#nicePrepare')
  await page.waitForSelector('#niceFolder')
  const uploadDir=await page.inputValue('#niceFolder')
  assert.deepEqual(fs.readdirSync(uploadDir),['01.png'])
  assert.deepEqual(fs.readFileSync(path.join(uploadDir,'01.png')),fs.readFileSync(path.join(dir,'图片','配图.png')))
  await page.fill('#niceInput','![图](images/01.png)')
  await click('#niceMatch')
  assert.match(await page.innerText('#niceState'),/没有识别/)
  await click('#niceDialog .close')
  const file=(await page.inputValue('#draft')).match(/images\/[a-f0-9]{32}\.png/)[0]
  const hosted='https://files.mdnice.com/user/123/example.png'
  fs.writeFileSync(path.join(store,folder,'mdnice.json'),JSON.stringify({[file]:hosted}))
  await page.reload()
  await page.locator('nav button').filter({hasText:'非门的工作原理'}).click()
  await page.waitForFunction(()=>document.querySelector('#draft').value.includes('编辑测试'))
  await click('#nice')
  const pasted=await page.evaluate(()=>navigator.clipboard.readText())
  assert.ok(pasted.includes(hosted)&&!pasted.includes(file))
  assert.ok((await page.inputValue('#draft')).includes(file))
  await page.evaluate(()=>{document.querySelector('#toast').textContent=''})
  const offline=await browser.newPage()
  offline.setDefaultTimeout(4500)
  const {pathToFileURL}=await import('node:url')
  await offline.goto(pathToFileURL(localFile).href)
  assert.equal(await offline.locator('img').evaluate(i=>i.naturalWidth),1)
  await offline.close()
  const img=page.frameLocator('#original').locator('img')
  assert.equal(await img.evaluate(i=>i.naturalWidth),1)
  await page.screenshot({path:path.join(tmp,'test.png')})
  console.log(tmp)
  await click('#rich')
  await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('已复制'))
  const rich=await page.evaluate(async()=>await (await (await navigator.clipboard.read())[0].getType('text/html')).text())
  assert.match(rich,/data:image\/png/)
  assert.doesNotMatch(rich,/alert\(1\)/)
  await click('#clean')
  await click('#candidates input')
  await click('#apply:enabled')
  await click('#copy')
  assert.doesNotMatch(await page.evaluate(()=>navigator.clipboard.readText()),/点击关注/)
  await page.fill('#draft','## 已编辑的稿件')
  await page.selectOption('#status','已发布')
  await page.waitForFunction(()=>document.querySelector('#saved').textContent.includes('已保存'))
  assert.match(await imp(),/跳过重复 3 篇/)
  await page.reload()
  await page.selectOption('#state','已发布')
  await click('nav button')
  await page.waitForFunction(()=>document.querySelector('#draft').value.includes('已编辑的稿件'))
  assert.equal(await page.locator('nav button').count(),1)
  await click('#manage')
  assert.equal(await page.locator('#pickList input').count(),1)
  await click('#pickAll')
  assert.match(await page.innerText('#picked'),/已编辑或已发布 1/)
  page.once('dialog',d=>d.dismiss())
  await click('#movePicked')
  await click('#manager .close')
  await click('#reset')
  assert.equal(await page.locator('nav button').count(),3)
  await click('#manage')
  await click('#pickUnknown')
  assert.equal(await page.locator('#pickList input:checked').count(),1)
  assert.match(await page.locator('#pickList label:has(:checked)').innerText(),/仅有 Markdown/)
  const move=async()=>{
    page.once('dialog',d=>d.accept())
    await click('#movePicked')
    await page.waitForSelector('#manager',{state:'hidden'})
  }
  await move()
  assert.equal(await page.locator('nav button').count(),2)
  assert.match(await imp(),/1 篇已在回收站/)
  const stale=await page.evaluate(async()=>{
    const items=(await api('list')).map(({id,revision})=>({id,revision}))
    items[1].revision++
    try{await api('trash',{items,restore:false})}catch(e){return e.message}
  })
  assert.match(stale,/文章已变动/)
  await page.reload()
  await page.waitForSelector('nav button')
  assert.equal(await page.locator('nav button').count(),2)
  await click('#manage')
  await click('#pickAll')
  await move()
  assert.ok(await page.isVisible('#empty'))
  await page.reload()
  await page.waitForSelector('#empty')
  await click('#manage')
  await click('#switchTrash')
  await page.waitForSelector('#pickList input')
  assert.equal(await page.locator('#pickList input').count(),3)
  await click('#pickAll')
  await click('#movePicked')
  await page.waitForSelector('#manager',{state:'hidden'})
  assert.equal(await page.locator('nav button').count(),3)
  await page.locator('nav button').filter({hasText:'非门的工作原理'}).click()
  await page.waitForFunction(()=>document.querySelector('#draft').value.includes('已编辑的稿件'))
  assert.equal(await page.inputValue('#status'),'已发布')
  assert.equal(await img.evaluate(i=>i.naturalWidth),1)
  await click('.import')
  await page.setInputFiles('#dir',store)
  await page.getByText(/所选目录包含拾页已存档/).waitFor()
  fs.writeFileSync(path.join(dir,'启动拾页.cmd'),'')
  await page.setInputFiles('#dir',dir)
  await page.getByText(/所选目录包含拾页程序/).waitFor()
  assert.equal(await page.locator('nav button').count(),3)
  await click('#importer .close')
  page.once('dialog',d=>d.dismiss())
  await click('#deleteArticle')
  assert.ok(fs.existsSync(localFile))
  const rejected=await page.evaluate(async()=>{
    try{await api('delete',{...current,revision:current.revision+1})}catch(e){return e.message}
  })
  assert.match(rejected,/文章已变动/)
  await page.fill('#draft','尚未自动保存')
  for(let remaining=2;remaining>=0;remaining--){
    page.once('dialog',d=>d.accept())
    await click('#deleteArticle')
    await page.waitForFunction(n=>!document.body.inert&&document.querySelectorAll('nav button').length===n,remaining)
    assert.equal(fs.existsSync(path.join(store,folder)),false)
    assert.ok(fs.existsSync(path.join(store,file)))
  }
  assert.ok(await page.isVisible('#empty'))
  assert.deepEqual(await page.evaluate(()=>api('trash')),[])
  assert.ok(fs.existsSync(path.join(dir,'非门.html')))
  console.log('PASS')
}finally{await browser?.close();child.kill()}
