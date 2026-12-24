import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {spawn} from 'node:child_process'
import {marked} from 'marked'
import {signature,samePicture} from './nice-image.mjs'

const home=path.dirname(fileURLToPath(import.meta.url))
const root=path.resolve(process.env.SHELF_DIR || path.join(home,'文章库'))
const port=Number(process.env.SHELF_PORT || 17635)
const origin='http://127.0.0.1:'+port
const libs={
  'pdf-lib.js':'pdf-lib/dist/pdf-lib.min.js',
  'pdf.js':'pdfjs-dist/build/pdf.min.mjs','pdf.worker.js':'pdfjs-dist/build/pdf.worker.min.mjs',
  'marked.js':'marked/lib/marked.umd.js','clean.js':'dompurify/dist/purify.min.js',
  'convert.js':'turndown/dist/turndown.js','qr.js':'jsqr/dist/jsQR.js'
}
const types={js:'text/javascript',html:'text/html',css:'text/css',png:'image/png',jpg:'image/jpeg',gif:'image/gif',webp:'image/webp',avif:'image/avif',bmp:'image/bmp'}
fs.mkdirSync(path.join(root,'images'),{recursive:true})
const digest=b=>createHash('sha256').update(b).digest('hex').slice(0,32)
const validId=id=>typeof id==='string'&&/^[a-f0-9]{32}$/.test(id)
const check=(condition,message)=>{if(!condition)throw Error(message)}
const read=file=>fs.readFileSync(file,'utf8')
function save(file,data){
  const tmp=file+'.'+randomUUID()+'.tmp'
  fs.writeFileSync(tmp,data)
  fs.renameSync(tmp,file)
}
async function buffer(stream,max=24*1024*1024){
  const out=[]
  let size=0
  for await(const part of stream){
    size+=part.length
    check(size<=max,'文件超出大小限制')
    out.push(part)
  }
  return Buffer.concat(out)
}
async function download(url,article){
  for(let i=0;i<4;i++){
    const u=new URL(url)
    const allowed=article ? u.hostname==='mp.weixin.qq.com' && /^\/s(?:\/|$)/.test(u.pathname)
      : /^(?:mmbiz|mmbiz[0-9]+|mmbizvideo|wx|mmbizimg)\.qpic\.cn$/.test(u.hostname) || /^mmbiz\.qlogo\.cn$/.test(u.hostname)
    check(allowed && u.protocol==='https:' && !u.port && !u.username && !u.password,
      i&&article?'微信跳转到了非正文页面，可能需要验证。请打开原文，完成验证后保存完整网页或粘贴图文。':'仅支持微信公开文章和微信图片')
    const r=await fetch(u,{redirect:'manual',signal:AbortSignal.timeout(14000)})
    if(r.status>=300 && r.status<400 && r.headers.has('location')){
      await r.body?.cancel()
      url=new URL(r.headers.get('location'),u).href
      continue
    }
    check(r.ok,'微信返回 '+r.status)
    return buffer(r.body,article?10*1024*1024:undefined)
  }
  throw Error('重定向次数过多')
}
function storeImage(b){
  const header=b.subarray(0,12).toString('hex')
  const ext=header.startsWith('89504e470d0a1a0a')?'png':header.startsWith('ffd8ff')?'jpg':
    header.startsWith('47494638')?'gif':header.startsWith('52494646')&&header.endsWith('57454250')?'webp':
    header.endsWith('6674797061766966')?'avif':header.startsWith('424d')?'bmp':''
  check(ext,'无法识别图片格式')
  const src='images/'+digest(b)+'.'+ext
  if(!fs.existsSync(path.join(root,src))) save(path.join(root,src),b)
  return {src}
}
function metadata(id){
  return JSON.parse(read(path.join(root,id,'info.json')))
}
// Keep article folders and shared images intact. Commit a batch in one rename.
const trashFile=path.join(root,'回收站.json')
function trashIds(){
  return new Set(fs.existsSync(trashFile)?JSON.parse(read(trashFile)):[])
}
function listArticles(trashed){
  const trash=trashIds()
  return fs.readdirSync(root).filter(id=>validId(id)&&trash.has(id)===trashed)
    .map(metadata).sort((a,b)=>b.created-a.created)
}
function deleteArticle({id,revision,created}){
  check(typeof id==='string'&&validId(id)&&!trashIds().has(id),'请先选择有效文章')
  const dir=path.resolve(root,id)
  check(path.dirname(dir)===root&&fs.lstatSync(dir,{throwIfNoEntry:false})?.isDirectory(),'文章目录不存在或无效')
  const info=metadata(id)
  check(info.id===id&&info.revision===revision&&info.created===created,'文章已变动，请刷新后重新选择')
  fs.rmSync(dir,{recursive:true,maxRetries:2})
  return {id}
}
function changeTrash({items,restore}){
  check(Array.isArray(items)&&items.length&&typeof restore==='boolean','请先选择文章')
  const trash=trashIds()
  for(const {id,revision} of items){
    check(validId(id)&&trash.has(id)===restore&&fs.existsSync(path.join(root,id,'info.json'))&&metadata(id).revision===revision,
      '文章已变动，请刷新后重新选择')
    if(restore)trash.delete(id)
    else trash.add(id)
  }
  save(trashFile,JSON.stringify([...trash],null,2))
  return {count:items.length}
}
// Export independent copies. Neither the original images nor previous exports
// should change when someone edits a numbered file in Explorer.
function numberedImages({id,revision}){
  check(validId(id)&&!trashIds().has(id),'请先选择文章')
  const dir=path.join(root,id),info=metadata(id)
  check(info.revision===revision,'文章已变动，请刷新后再试')
  const html=marked.parse(read(path.join(dir,'编辑稿.md')))
  const refs=Array.from(html.matchAll(/<img\b[^>]*?\ssrc=["'](images\/[a-f0-9]{32}\.(?:png|jpg|gif|webp|avif|bmp))["']/gi),m=>m[1])
  check(refs.length,'编辑稿中没有已保存到本机的图片')
  const processed=refs.filter(src=>info.imageSources?.[src])
  const images=processed.length?processed:refs
  const files=images.map((src,i)=>({
    src,name:String(i+1).padStart(2,'0')+path.extname(src)
  }))
  const base=path.join(dir,(processed.length?'去水印图片-':'编辑稿图片-')+digest(images.join('\n')).slice(0,8))
  let folder=base
  for(let version=2;fs.existsSync(folder);version++){
    if(fs.lstatSync(folder).isDirectory()&&fs.readdirSync(folder).length===files.length&&files.every(({src,name})=>{
      const file=path.join(folder,name)
      return fs.lstatSync(file,{throwIfNoEntry:false})?.isFile()&&digest(fs.readFileSync(file))===path.parse(src).name
    }))return {folder,count:images.length,processed:!!processed.length}
    folder=base+'-'+version
  }
  for(const {src} of files)check(fs.existsSync(path.join(root,src)),'本地图片缺失，请检查文章库中的 images 文件夹')
  fs.mkdirSync(folder)
  for(const {src,name} of files)fs.copyFileSync(path.join(root,src),path.join(folder,name),fs.constants.COPYFILE_EXCL)
  return {folder,count:images.length,processed:!!processed.length}
}
function openFolder(folder){
  if(process.platform!=='win32')return false
  return new Promise(resolve=>{
    const explorer=spawn(path.join(process.env.SystemRoot,'explorer.exe'),[folder],{stdio:'ignore'})
    explorer.once('error',()=>resolve(false))
    explorer.once('spawn',()=>{explorer.unref();resolve(true)})
  })
}
const niceLink=/^https:\/\/files\.mdnice\.com\/user\/[0-9]+\/[A-Za-z0-9_-]+\.(?:png|jpe?g|webp|gif|bmp|avif)$/i
function hostedLinks(dir){
  const file=path.join(dir,'mdnice.json')
  if(!fs.existsSync(file))return {}
  return Object.fromEntries(Object.entries(JSON.parse(read(file))).filter(([,url])=>niceLink.test(url)))
}
async function mdnice(data){
  check(validId(data.id),'文章编号无效')
  const dir=path.join(root,data.id)
  const draft=read(path.join(dir,'编辑稿.md'))
  const refs=[...new Set(draft.match(/images\/[a-f0-9]{32}\.(?:png|jpg|gif|webp|avif|bmp)/g)||[])]
  const known=hostedLinks(dir)
  if(data.action==='prepare'){
    const todo=refs.filter(src=>!known[src])
    if(!todo.length)return {known}
    const folder=fs.mkdtempSync(path.join(dir,'MDNice-待上传-'))
    for(const src of todo){
      const num=String(refs.indexOf(src)+1).padStart(Math.max(2,String(refs.length).length),'0')
      fs.copyFileSync(path.join(root,src),path.join(folder,num+path.extname(src)))
    }
    return {folder,count:todo.length,known}
  }
  // Uploads can finish out of order. Never infer a match from position.
  const urls=[...new Set(data.urls)]
  check(data.action==='match'&&urls.length&&urls.length<=200&&urls.every(u=>typeof u==='string'&&niceLink.test(u)),'请提供 MDNice 自带图床的图片链接，每次最多 200 条')
  const matches={}
  const samples=new Map(),candidates=new Map()
  async function identify(bytes){
    const remote=await signature(bytes)
    if(!remote)return
    let candidate
    for(const src of refs){
      if(!samples.has(src))samples.set(src,signature(path.join(root,src)).catch(()=>null))
      if(!samePicture(remote,await samples.get(src)))continue
      if(candidate)return
      candidate=src
    }
    return candidate
  }
  let failed=0
  for(let i=0;i<urls.length;i+=4){
    await Promise.all(urls.slice(i,i+4).map(async url=>{
      try{
        const r=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(15000)})
        if(!r.ok){await r.body?.cancel();failed++;return}
        const bytes=await buffer(r.body)
        const hash=digest(bytes)
        const src=refs.find(s=>s.startsWith('images/'+hash+'.'))
        if(src)matches[src]=url
        else{
          const candidate=await identify(bytes)
          if(candidate&&!known[candidate])candidates.set(candidate,candidates.has(candidate)?null:url)
        }
      }catch{failed++}
    }))
  }
  const merged=hostedLinks(dir)
  let visual=0
  for(const [src,url] of candidates){
    if(!url||matches[src]||merged[src])continue
    matches[src]=url
    visual++
  }
  Object.assign(merged,matches)
  if(Object.keys(matches).length)save(path.join(dir,'mdnice.json'),JSON.stringify(merged,null,2))
  return {known:merged,count:Object.keys(matches).length,failed,visual}
}
// Render files relative to the article folder even when opened without the server.
function linkImages(dir,content){
  const refs=new Set(content.match(/images\/[a-f0-9]{32}\.(?:png|jpg|gif|webp|avif|bmp)/g))
  if(!refs.size)return
  fs.mkdirSync(path.join(dir,'images'),{recursive:true})
  for(const ref of refs){
    const from=path.join(root,ref),to=path.join(dir,ref)
    if(fs.existsSync(to)||!fs.existsSync(from))continue
    try{fs.linkSync(from,to)}catch{fs.copyFileSync(from,to)}
  }
}
async function createPdf(req){
  const form=await new Response(await buffer(req,202*1024*1024),{headers:{'Content-Type':req.headers['content-type']}}).formData()
  const pages=JSON.parse(form.get('pages'))
  check(Array.isArray(pages)&&pages.length&&pages.every(src=>typeof src==='string'&&
    /^images\/[a-f0-9]{32}\.jpg$/.test(src)&&fs.existsSync(path.join(root,src))),'PDF 页面不完整')
  const originals=[]
  for(const file of form.getAll('pdf')){
    const bytes=Buffer.from(await file.arrayBuffer())
    check(bytes.subarray(0,1024).includes('%PDF-'),'无法识别 PDF 文件')
    originals.push(bytes)
  }
  check(originals.length,'缺少 PDF 文件')
  const now=new Date()
  return create({title:form.get('title'),account:'本地 PDF',date:now.toLocaleDateString('sv-SE'),
    key:'pdf:'+originals.map(digest).join(','),images:pages.length,
    draft:pages.map((src,i)=>'![第 '+(i+1)+' 页]('+src+')').join('\n\n'),
    preview:pages.map((src,i)=>'<p><img src="'+src+'" alt="第 '+(i+1)+' 页"></p>').join('')},originals)
}
function create(data,originals=[]){
  check(typeof data.title==='string' && data.title.trim() && typeof data.draft==='string','缺少标题或正文')
  const id=digest(data.key)
  const dir=path.join(root,id)
  if(fs.existsSync(dir))return {duplicate:true,id,trashed:trashIds().has(id)}
  const tmp=path.join(root,'.incoming-'+randomUUID())
  fs.mkdirSync(tmp)
  const info={id,title:data.title,account:data.account,author:data.author,date:data.date,url:data.url,
    status:'未编辑',created:Date.now(),missing:data.missing||0,images:data.images||0,revision:1}
  if(originals.length)info.pdfCount=originals.length
  originals.forEach((bytes,i)=>save(path.join(tmp,'原文'+(originals.length===1?'':'-'+(i+1))+'.pdf'),bytes))
  linkImages(tmp,data.draft+'\n'+data.preview)
  const offline='<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src \'self\' data:; style-src \'unsafe-inline\'; base-uri \'none\'"><style>body{max-width:677px;margin:32px auto;padding:0 20px;line-height:1.8}img{max-width:100%}</style>'
  const files={'info.json':JSON.stringify(info,null,2),'编辑稿.md':data.draft,'初稿.md':data.draft,
    '预览.html':offline+data.preview,'原文.html':data.html,'原文.md':data.md}
  for(const [name,body] of Object.entries(files)){
    if(typeof body==='string') save(path.join(tmp,name),body)
  }
  fs.renameSync(tmp,dir)
  return info
}
const server=http.createServer(async(req,res)=>{
  const {method,url}=req
  res.setHeader('Cache-Control','no-store')
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' blob: data:; frame-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'")
  function send(body,type='application/json'){
    res.setHeader('Content-Type',type+'; charset=utf-8')
    res.end(type==='application/json'?JSON.stringify(body):body)
  }
  try{
    check(req.headers.host===origin.slice(7) && (!req.headers.origin||req.headers.origin===origin),'来源不匹配')
    if(method==='GET'){
      if(url==='/api/list'||url==='/api/trash')return send(listArticles(url==='/api/trash'))
      const id=url.split('/')[2]
      if(validId(id)&&url==='/api/'+id){
        check(!trashIds().has(id),'文章已移入回收站，请先恢复')
        const file=name=>read(path.join(root,id,name))
        return send({...metadata(id),hosted:hostedLinks(path.join(root,id)),draft:file('编辑稿.md'),initial:file('初稿.md'),preview:file('预览.html').replace(/^<!doctype html>.*?<\/style>/i,'')})
      }
      const name=url==='/'?'index.html':url.slice(1)
      if(/^pdf-assets\/(cmaps|standard_fonts|wasm|iccs)\/[\w.-]+\.(bcmap|pfb|ttf|wasm|icc|js)$/.test(name)){
        const asset=path.join(home,'node_modules','pdfjs-dist',name.slice(11))
        return send(fs.readFileSync(asset),name.endsWith('.wasm')?'application/wasm':name.endsWith('.js')?types.js:'application/octet-stream')
      }
      const file=Object.hasOwn(libs,name)?path.join(home,'node_modules',libs[name]):
        ['index.html','app.js','pdf-import.js','watermark.js','style.css'].includes(name)?path.join(home,'public',name):
        /^images\/[a-f0-9]{32}\.(png|jpg|gif|webp|avif|bmp)$/.test(name)?path.join(root,name):null
      if(!file){res.statusCode=404;return send({error:'找不到资源'})}
      return send(fs.readFileSync(file),types[name.split('.').pop()])
    }
    check(method==='POST' && req.headers.origin===origin && req.headers['x-shelf']==='1','请从本地素材库操作')
    if(url==='/api/image')return send(storeImage(await buffer(req)))
    if(url==='/api/pdf')return send(await createPdf(req))
    const data=JSON.parse(await buffer(req,64*1024*1024))
    if(url==='/api/trash')return send(changeTrash(data))
    if(url==='/api/delete')return send(deleteArticle(data))
    if(url==='/api/image-folder'){
      const result=numberedImages(data)
      if(data.open===true)result.opened=await openFolder(result.folder)
      return send(result)
    }
    if(url==='/api/mdnice')return send(await mdnice(data))
    if(url==='/api/remote-image')return send(storeImage(await download(data.url,false)))
    if(url==='/api/article')return send({html:(await download(data.url,true)).toString()})
    if(url==='/api/create')return send(create(data))
    if(url==='/api/save' && validId(data.id)){
      check(!trashIds().has(data.id),'文章已移入回收站，请先恢复')
      const info=metadata(data.id)
      check(info.revision===data.revision,'此文章已在别处修改，请先复制编辑稿再刷新页面')
      check(['未编辑','已编辑','已发布'].includes(data.status) && typeof data.draft==='string' && data.title.trim(),'请检查标题和状态')
      for(const k of ['account','author','date','title','url','status'])info[k]=data[k]
      if(data.imageSources){
        const image=/^images\/[a-f0-9]{32}\.(png|jpg|gif|webp|avif|bmp)$/
        info.imageSources=Object.fromEntries(Object.entries(data.imageSources)
          .filter(([key,value])=>image.test(key)&&typeof value==='string'&&image.test(value)&&data.draft.includes(key)))
      }
      info.revision++
      const dir=path.join(root,info.id)
      linkImages(dir,data.draft)
      save(path.join(dir,'编辑稿.md'),data.draft)
      save(path.join(dir,'info.json'),JSON.stringify(info,null,2))
      return send(info)
    }
    throw Error('无效请求')
  }catch(e){res.statusCode=400;send({error:e.message==='fetch failed'?'网络连接失败，请改用文件夹导入':e.message})}
})
server.listen(port,'127.0.0.1',()=>console.log('拾页  '+origin+'\n本地目录  '+root))
