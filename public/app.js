'use strict'
const $=id=>document.getElementById(id)
const el=(tag,text,cls)=>{const node=document.createElement(tag);node.textContent=text;if(cls)node.className=cls;return node}
const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const convert=new TurndownService({headingStyle:'atx',codeBlockStyle:'fenced'})
const emphasis=new TurndownService({headingStyle:'atx',codeBlockStyle:'fenced'})
emphasis.addRule('styled-bold',{
  filter:n=>n.nodeName==='SPAN'&&/^(bold|bolder|[6-9]00)$/.test(n.style.fontWeight)&&!n.closest('strong,b,code'),
  replacement:text=>text.trim()?'<strong>'+text+'</strong>':text
})
convert.addRule('sections',{filter:['section'],replacement:text=>'\n\n'+text+'\n\n'})
convert.addRule('tables',{filter:'table',replacement:(_,node)=>'\n\n'+node.outerHTML+'\n\n'})
const localImg=/^images\/[a-f0-9]{32}\.(png|jpg|gif|webp|avif|bmp)$/
const mdImage=/(!\[[^\]\n]*\]\(\s*<?)([^>\n]+?)(>?(?:\s+"[^"]*")?\))/g
let toastTimer
function toast(msg){
  clearTimeout(toastTimer)
  $('toast').textContent=msg
  $('toast').hidden=false
  toastTimer=setTimeout(()=>$('toast').hidden=true,5000)
}
async function api(endpoint,data){
  const res=await fetch('/api/'+endpoint,data===undefined?{}:{
    method:'POST',headers:{'X-Shelf':'1'},body:data instanceof Blob||data instanceof FormData?data:JSON.stringify(data)
  })
  const result=await res.json()
  if(!res.ok)throw Error(result.error)
  return result
}
function safeURL(value){
  try{const u=new URL(value);return u.protocol==='https:'?u.href:''}catch{return ''}
}
// WeChat emits one sibling <code> per line. Turndown reads only the first.
function normalizeCodeBlocks(root){
  for(const pre of root.querySelectorAll('pre')){
    const lines=Array.from(pre.children)
    if(!lines.length||lines.some(n=>n.localName!=='code')||
       Array.from(pre.childNodes).some(n=>n.nodeType===3&&n.textContent.trim()))continue
    const gutter=pre.previousElementSibling
    if(gutter?.localName==='ul'&&gutter.children.length===lines.length&&
       Array.from(gutter.children).every(n=>n.localName==='li'&&!n.hasChildNodes()))gutter.remove()
    const block=lines[0].cloneNode(false)
    for(const [i,line] of lines.entries()){
      if(i)block.append('\n')
      if(!line.textContent&&line.querySelectorAll('br').length===1)continue
      for(const br of line.querySelectorAll('br'))br.replaceWith('\n')
      block.append(...line.childNodes)
    }
    const walker=document.createTreeWalker(block,NodeFilter.SHOW_TEXT)
    while(walker.nextNode())walker.currentNode.data=walker.currentNode.data.replaceAll('\u00a0',' ')
    pre.replaceChildren(block)
    pre.style.whiteSpace='pre-wrap'
    pre.style.textAlign='left'
    pre.style.overflowWrap='anywhere'
  }
}
// WeChat draws a frame with padding around a second, white section.
// Keep the Markdown between blank lines so headings and fences still parse.
function preserveFrames(root,draft){
  let cursor=0
  const framed=new Set()
  for(const rule of root.querySelectorAll('section[style],div[style]')){
    const line=rule.style
    if(line.borderTopStyle!=='dashed'||rule.textContent.trim())continue
    let inner,outer
    for(let n=rule.parentElement;n;n=n.parentElement){
      if(!n.style.backgroundColor||!parseFloat(n.style.paddingTop))continue
      if(!inner)inner=n
      else{outer=n;break}
    }
    if(!outer||framed.has(outer)||outer.style.backgroundColor!==line.borderTopColor)continue
    const body=convert.turndown(outer.innerHTML).trim()
    if(!body)continue
    const start=draft.indexOf(body,cursor)
    if(start<0)continue
    const end=start+body.length
    if((start&&draft[start-1]!=='\n')||(end<draft.length&&draft[end]!=='\n'))continue
    const style='box-sizing:border-box;border:'+outer.style.paddingTop+' solid '+outer.style.backgroundColor+
      ';padding:'+inner.style.padding+';background-color:'+inner.style.backgroundColor+';margin:16px 0'
    const opening='<section style="'+esc(style)+'">\n<section style="border-top:'+esc(line.borderTop)+'"></section>'
    const block=opening+'\n\n'+body+'\n\n</section>'
    draft=draft.slice(0,start)+block+draft.slice(end)
    cursor=start+block.length
    framed.add(outer)
  }
  return draft
}
// Keep decorative heading rows intact, but leave ordinary paragraphs editable.
// Match the Markdown produced by this importer, never replace a modified passage.
function preserveTypography(root,draft){
  const edits=[]
  let cursor=0
  function replaceBlock(node,replacement){
    const source=convert.turndown(node.innerHTML).trim()
    if(!source||!replacement||source===replacement)return false
    const start=draft.indexOf(source,cursor),end=start+source.length
    if(start<0||(start&&draft[start-1]!=='\n')||(end<draft.length&&draft[end]!=='\n'))return false
    edits.push({start,end,replacement})
    cursor=end
    return true
  }
  for(const n of root.querySelectorAll('section,div,p')){
    if(n.closest('pre,code,table'))continue
    const [left,right]=n.children
    if(n.children.length===2&&right.style.display==='flex'&&left.textContent.trim()&&
       right.textContent.trim()&&left.querySelector('[style*="gradient"]')&&
       !n.querySelector('img,pre,table')){
      const heading=n.cloneNode(true)
      for(const part of heading.querySelectorAll('[style]')){
        if(part.style.backgroundClip==='text')part.style.color='transparent'
      }
      // A blank line ends a raw HTML block in Markdown.
      replaceBlock(n,heading.outerHTML.replace(/\n\s*\n/g,'\n'))
    }
    if(n.style.display==='flex'&&n.children.length===2&&right.style.backgroundColor&&
       right.style.borderRadius&&!n.querySelector('img,pre,a,table')){
      const badge=[left,...left.querySelectorAll('[style]')].find(node=>
        node.style.backgroundColor&&node.style.borderRadius&&node.textContent.trim())
      if(badge&&badge.textContent.trim().length<=6&&right.textContent.trim()){
        const ink=right.style.color||Array.from(right.querySelectorAll('[style]')).find(x=>x.style.color)?.style.color
        const size=badge.style.height||'39px'
        const row='display:flex;align-items:flex-start;margin:16px 0;line-height:1.6'
        const tag='flex:none;box-sizing:border-box;text-align:center;color:white;white-space:nowrap;'+
          'font-size:17px;min-width:'+size+';line-height:'+size+';border-radius:'+badge.style.borderRadius+
          ';background-color:'+badge.style.backgroundColor+';z-index:1'
        const card='flex:1;min-width:0;box-sizing:border-box;padding:'+(right.style.padding||'10px 14px')+
          ';margin:'+right.style.margin+';border-radius:'+right.style.borderRadius+
          ';background-color:'+right.style.backgroundColor+';color:'+(ink||'inherit')
        replaceBlock(n,'<section style="'+row+'">\n<strong style="'+esc(tag)+'">'+esc(badge.textContent.trim())+
          '</strong>\n<strong style="'+esc(card)+'">'+esc(right.textContent.trim())+'</strong>\n</section>')
      }
    }
    if(!n.querySelector('span[style*="font-weight"]')||n.querySelector('p,section,div,pre,table,img'))continue
    // HTML emphasis also works inside words and across adjacent styled spans.
    replaceBlock(n,emphasis.turndown(n.innerHTML).trim().replaceAll('</strong><strong>',''))
  }
  for(const {start,end,replacement} of edits.reverse())draft=draft.slice(0,start)+replacement+draft.slice(end)
  return draft
}
function calloutStart(draft,start,body,initial,link){
  const preceding=draft.slice(0,start).trimEnd()
  if(preceding.endsWith(body))return preceding.length-body.length
  // Text can change while editing. Use the same paragraphs directly above
  // the icon, provided the preceding paragraph or section still matches.
  const marker=initial.indexOf(link)
  if(marker<0||marker!==initial.lastIndexOf(link))return -1
  const before=initial.slice(0,marker).trimEnd()
  if(!before.endsWith(body))return -1
  const prior=before.slice(0,-body.length).trimEnd().split('\n').pop()
  let pos=preceding.length
  for(const part of body.split(/\n\s*\n/)){
    const line=preceding.slice(0,pos).trimEnd()
    pos=line.lastIndexOf('\n')+1
    if(!line||!part||/^(?:#|<|\x60{3}|!?\[)/.test(line.slice(pos)))return -1
  }
  return preceding.slice(0,pos).trimEnd().split('\n').pop()===prior?pos:-1
}
// Keep image layout at each occurrence: one file may be used both as a
// thumbnail and as a banner. The editable source keeps Markdown image links.
function imageLayout(root,draft,initial,sources={}){
  const bySrc=new Map()
  for(const img of root.querySelectorAll('img')){
    const src=img.getAttribute('src')
    if(!localImg.test(src))continue
    if(!bySrc.has(src))bySrc.set(src,[])
    bySrc.get(src).push(img)
  }
  const edits=[]
  for(const match of draft.matchAll(mdImage)){
    const img=bySrc.get(sources[match[2]]||match[2])?.shift()
    if(!img)continue
    const start=match.index,end=start+match[0].length
    const standalone=(!start||draft[start-1]==='\n')&&(end===draft.length||draft[end]==='\n')
    const tag=document.createElement('img')
    tag.setAttribute('src',match[2])
    tag.alt=match[1].slice(2,match[1].indexOf(']'))
    const width=img.getAttribute('width')
    const size=img.style.width||(/^\d+$/.test(width)?width+'px':width)
    if(size)tag.style.width=size
    let align='',row
    for(let parent=img.parentElement;parent;parent=parent.parentElement){
      if(parent.textContent.trim()){
        if(parent.style.display==='flex'&&parent.children.length===2)row=parent
        break
      }
      align||=parent.style.textAlign
      if(!tag.style.width&&/^[\d.]+(?:px|em|rem)$/.test(parent.style.width))tag.style.width=parent.style.width
    }
    if(!tag.style.width&&!align)continue
    for(const key of ['borderRadius','fontSize','verticalAlign','margin','display']){
      if(key==='fontSize'&&!/em$/.test(tag.style.width))continue
      if(img.style[key])tag.style[key]=img.style[key]
    }
    tag.style.maxWidth='100%'
    tag.style.height='auto'
    if(/^\d+px$/.test(tag.style.width))tag.width=parseInt(tag.style.width)
    if(standalone&&row&&row.lastElementChild.contains(img)&&row.lastElementChild.style.alignSelf==='flex-end'){
      const card=row.firstElementChild
      const body=convert.turndown(card.innerHTML).trim()
      const pos=calloutStart(draft,start,body,initial,match[0])
      if(body&&pos>=0&&card.style.backgroundColor&&
         !card.querySelector('img')&&!row.lastElementChild.textContent.trim()&&(!pos||draft[pos-1]==='\n')){
        const panel=card.cloneNode(false)
        panel.style.minWidth='0'
        panel.style.textAlign='left'
        const inset=card.firstElementChild?.style.padding
        const open='<section style="display:flex;align-items:flex-end;margin:16px 0;line-height:1.6">\n'+
          '<section style="'+esc(panel.style.cssText)+'">\n<section style="padding:'+esc(inset||'0 12px')+'">'
        const icon='<section style="flex:none;min-width:5%;text-align:center;line-height:0">'+tag.outerHTML+'</section>'
        edits.push({start:pos,end,html:open+'\n\n'+draft.slice(pos,start).trimEnd()+'\n\n</section>\n</section>\n'+icon+'\n</section>'})
        continue
      }
    }
    if(standalone&&['center','right'].includes(align)){
      tag.style.display='block'
      tag.style.marginLeft='auto'
      tag.style.marginRight=align==='center'?'auto':'0'
    }
    edits.push({start,end,html:tag.outerHTML})
  }
  for(const {start,end,html} of edits.reverse())draft=draft.slice(0,start)+html+draft.slice(end)
  return draft
}
function formattedMarkdown(root=safeBody(current.preview).content,article=current){
  return imageLayout(root,article.draft,article.initial,article.imageSources)
}
function safeBody(html){
  const t=document.createElement('template')
  t.innerHTML=DOMPurify.sanitize(html,{
    ALLOWED_TAGS:'p div span section article header footer blockquote br hr em strong b i u s del sub sup h1 h2 h3 h4 h5 h6 a img code pre table thead tbody tfoot tr td th ol ul li figure figcaption mark small center font'.split(' '),
    ALLOWED_ATTR:'style src href alt title width height colspan rowspan align color data-src data-original'.split(' '),
    ALLOW_DATA_ATTR:false
  })
  for(const n of t.content.querySelectorAll('[style]')){
    const style=n.style
    for(const key of Array.from(style)){
      if(key==='z-index'&&style.zIndex==='1')continue
      if(!/^(?:font|color|line-height|letter-spacing|text-|background|border|padding|margin|display|width|height|max-|min-|align-|justify-|flex|list-style|white-space|overflow-wrap|word-|vertical-align|box-sizing|gap|float|clear|opacity)/.test(key)
        ||/url\s*\(|expression|image-set|var\(|\\|@/i.test(style.getPropertyValue(key)))style.removeProperty(key)
    }
  }
  for(const a of t.content.querySelectorAll('a'))if(!safeURL(a.getAttribute('href')))a.removeAttribute('href')
  normalizeCodeBlocks(t.content)
  return t
}
// Some WeChat editors use heading tags for ordinary lines and blank spacers.
function hasWechatLines(root){
  return root.querySelectorAll('h1 > span').length>=2&&!!root.querySelector('h1 > span > br, h2 > span > br')
}
function articleBody(isDraft,article=current,source=safeBody(article.preview)){
  const root=source.content
  const wechat=hasWechatLines(root)
  const t=isDraft?safeBody(marked.parse(formattedMarkdown(root,article))):source
  if(!wechat)return {t,wechat:false}
  if(isDraft){
    const blocks='p,h1,h2,h3,h4,h5,h6'
    const paragraphs=[...t.content.querySelectorAll(blocks)]
    for(const block of root.querySelectorAll(blocks)){
      const align=block.style.textAlign||block.getAttribute('align')
      const text=block.textContent.trim()
      if(!align||!text)continue
      const matches=paragraphs.filter(p=>p.textContent.trim()===text)
      if(matches.length===1)matches[0].style.textAlign=align
    }
    // Keep edited text authoritative. Restore emphasis only on surviving text.
    const walker=document.createTreeWalker(t.content,NodeFilter.SHOW_TEXT)
    const nodes=[]
    while(walker.nextNode())if(!walker.currentNode.parentElement?.closest('pre,code'))nodes.push(walker.currentNode)
    let cursor=0
    for(const span of root.querySelectorAll('span[style]')){
      const text=span.textContent.trim()
      if(!text||(!span.style.color&&!span.style.fontWeight&&!span.style.backgroundColor))continue
      // A wrapper may carry a white background over a nested highlight.
      if([...span.querySelectorAll('span[style]')].some(child=>child.textContent.trim()===text&&child.style.backgroundColor))continue
      const i=nodes.findIndex((node,j)=>j>=cursor&&node.data.includes(text))
      if(i<0)continue
      const match=nodes[i].splitText(nodes[i].data.indexOf(text))
      nodes[i]=match.splitText(text.length)
      cursor=i
      const mark=el('span',text)
      for(let n=span;n?.localName==='span';n=n.parentElement){
        for(const key of ['color','fontWeight','backgroundColor','fontSize','letterSpacing']){
          if(!mark.style[key]&&n.style[key])mark.style[key]=n.style[key]
        }
      }
      match.replaceWith(mark)
    }
  }
  const box=document.createElement('section')
  box.style.cssText='max-width:677px;margin:0 auto;font-size:16.5px;line-height:25.5px;color:#191919;text-align:justify'
  box.append(t.content)
  for(const n of box.querySelectorAll('h1,h2,h3,h4,h5,h6,p')){
    n.style.cssText='margin:0;font:inherit;color:inherit;'+n.style.cssText
    if(!n.hasChildNodes())n.append(document.createElement('br'))
  }
  for(const img of box.querySelectorAll('img')){
    img.style.maxWidth='100%'
    if(parseFloat(img.style.width)>=600&&img.style.width.endsWith('px')){
      img.style.display='block'
      img.style.height='auto'
    }
  }
  t.content.append(box)
  return {t,wechat:true}
}
function displayBody(html){
  const t=typeof html==='string'?safeBody(html):html
  // External navigation inside the preview would replace it with a CSP error.
  for(const link of t.content.querySelectorAll('a[href]')){
    link.target='_blank'
    link.rel='noopener noreferrer'
  }
  for(const img of t.content.querySelectorAll('img')){
    if(!localImg.test(img.getAttribute('src')))img.replaceWith(el('small','〔图片未归档 · '+(img.alt||'请核对原文')+'〕'))
    else img.style.maxWidth='100%'
  }
  return t
}
function displayHTML(html){return displayBody(html).innerHTML}
const articleStyle='{padding:20px;margin:0;color:#273531;font:16px/1.85 "Microsoft YaHei",sans-serif;overflow-wrap:anywhere}img{max-width:100%}table{border-collapse:collapse}td,th{padding:5px;border:1px solid #ddd}pre{white-space:pre-wrap}blockquote{margin:12px 0;border-left:3px solid #25896d;background:#f2f7f5;padding:5px 14px}'
function frame(html){
  return '<!doctype html><meta charset="utf-8"><style>body'+articleStyle+'</style>'+displayHTML(html)
}
function normalize(s){
  try{s=decodeURIComponent(s)}catch{}
  const parts=[]
  for(const x of s.replaceAll('\\','/').split('/')){
    if(x==='..')parts.pop()
    else if(x && x!=='.')parts.push(x)
  }
  return parts.join('/').normalize('NFC').toLowerCase()
}
function importFiles(files){
  const paths=new Set(files.filter(f=>f.webkitRelativePath).map(f=>normalize(f.webkitRelativePath)))
  for(const name of paths){
    const dir=name.slice(0,name.lastIndexOf('/')+1)
    if(name===dir+'启动拾页.cmd'||(name===dir+'server.mjs'&&paths.has(dir+'public/app.js')&&paths.has(dir+'launch.mjs'))){
      $('progress').textContent='所选目录包含拾页程序，已停止导入。请只选择下载器导出的文章文件夹。'
      return
    }
    if(name===dir+'info.json'&&paths.has(dir+'初稿.md')&&paths.has(dir+'编辑稿.md')){
      $('progress').textContent='所选目录包含拾页已存档的文章，已停止导入。请选择原始下载文件夹。'
      return
    }
  }
  const jobs=filesToJobs(files.filter(f=>!/(^|\/)(node_modules|\.git|\.codex)\//.test(normalize(f.webkitRelativePath))))
  if(!jobs.length&&paths.size){
    $('progress').textContent='未找到可导入的 HTML 或 Markdown。已忽略项目依赖和工具目录。'
    return
  }
  return run(jobs)
}
function filesToJobs(files){
  const index=new Map(),pairs=new Map(),byName=new Map()
  for(const f of files){
    const name=normalize(f.webkitRelativePath||f.name)
    const ext=name.split('.').pop()
    if(['html','htm','markdown','md'].includes(ext)){
      if(/(?:^|\/)[^/]+(?:_files|\.files|_文件)\//.test(name))continue
      const key=name.slice(0,name.lastIndexOf('.'))
      if(!pairs.has(key))pairs.set(key,{title:f.name.replace(/\.[^.]+$/,''),base:key.slice(0,key.lastIndexOf('/')+1)})
      pairs.get(key)[ext.startsWith('h')?'htmlFile':'mdFile']=f
    }else if(/\.(png|gif|jpe?g|webp|avif|bmp|jfif|jpe|dat)$/i.test(name)||f.type.startsWith('image/')){
      index.set(name,f)
      const short=normalize(f.name)
      byName.set(short,byName.has(short)?null:f)
    }
  }
  // Some exporters put the two formats into separate directories.
  const groups=new Map()
  for(const job of pairs.values()){
    const name=normalize(job.title)
    if(!groups.has(name))groups.set(name,[])
    groups.get(name).push(job)
  }
  const jobs=[]
  for(const group of groups.values()){
    const h=group.find(j=>j.htmlFile&&!j.mdFile)
    const m=group.find(j=>j.mdFile&&!j.htmlFile)
    if(group.length===2&&h&&m&&
       (/(^|\/)(html|md|markdown)\/$/.test(h.base)||/(^|\/)(html|md|markdown)\/$/.test(m.base))&&
       h.base.replace(/(^|\/)(html|md|markdown)\/$/,'$1')===m.base.replace(/(^|\/)(html|md|markdown)\/$/,'$1')){
      jobs.push({...h,mdFile:m.mdFile,mdBase:m.base})
    }else jobs.push(...group)
  }
  return jobs.map(job=>({...job,index,byName}))
}
function extract(html){
  const template=document.createElement('template')
  template.innerHTML=html
  const doc=template.content
  const value=q=>doc.querySelector(q)?.textContent.trim()||''
  const prop=q=>doc.querySelector(q)?.getAttribute('content')||''
  const body=doc.querySelector('#js_content,.rich_media_content,article,.article-content')
  if(!body && /当前环境异常|完成验证后|访问过于频繁|该内容已被发布者删除|内容已被删除/.test(doc.textContent))throw Error('微信要求验证或正文不可用，请在浏览器打开后保存完整网页或粘贴图文')
  const heading=value('#activity-name')||prop('meta[property="og:title"]')||value('title')||value('h1')
  const account=value('#js_name')||value('.profile_nickname')||html.match(/(?:var\s+nickname\s*=|nick_name\s*:)\s*["']([^"']+)["']/)?.[1]
  const author=prop('meta[name="author"]')||value('#js_author_name,.rich_media_meta_text')
  const url=safeURL(prop('meta[property="og:url"]')||doc.querySelector('link[rel="canonical"]')?.getAttribute('href'))
  const date=value('#publish_time')||prop('meta[property="article:published_time"]')||html.match(/(?:var\s+createTime|var\s+create_time)\s*=\s*["']([^"']+)/)?.[1]
  doc.querySelectorAll('script,style,title,noscript,iframe,form').forEach(n=>n.remove())
  return {body:body?body.innerHTML:template.innerHTML,heading,account,author,url,date,hasArticle:!!body}
}
function dateOf(s){
  const m=s?.match(/(20\d\d)[年./_-](\d{1,2})[月./_-](\d{1,2})/)
  return m?m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0'):''
}
async function importOne(job,fallback){
  const html=job.htmlFile?await job.htmlFile.text():job.remote?(await api('article',{url:job.url})).html:job.html
  const md=job.mdFile?await job.mdFile.text():job.md
  const parsed=extract(html||'')
  if(job.remote&&!parsed.hasArticle)throw Error('未找到公开正文，请保存完整网页或粘贴图文')
  const title=job.manualTitle||parsed.heading||md?.match(/^#\s+(.+)$/m)?.[1]||job.title
  const account=parsed.account||fallback||'未分类'
  const url=safeURL(job.url)||parsed.url||safeURL(md?.match(/(?:原文链接|来源)[：:\s]+(https:\/\/mp\.weixin\.qq\.com\/s[\w?&=/%.-]+)/)?.[1])
  const date=dateOf(parsed.date)||dateOf(job.title)
  const key=url||[account,title,date].join('|')
  const cache=new Map(),stored=new Set(),failed=new Set()
  async function resolveImage(src,base=job.base){
    if(!src)return ''
    const cacheKey=(base||'')+src
    if(cache.has(cacheKey))return cache.get(cacheKey)
    const short=normalize(src.split(/[?#]/)[0]).split('/').pop()
    let result=''
    try{
      const file=job.index?.get(normalize(base+src.split(/[?#]/)[0]))||job.byName?.get(short)
      if(file)result=(await api('image',file)).src
      else if(/^data:image\/(?:png|gif|jpeg|webp|bmp|avif);base64,/i.test(src)){
        const b=atob(src.split(',')[1])
        result=(await api('image',new Blob([Uint8Array.from(b,c=>c.charCodeAt(0))]))).src
      }else if(/^(https?:)?\/\//.test(src)){
        result=(await api('remote-image',{url:src.replace(/^(?:http:)?\/\//,'https://')})).src
      }
    }catch{}
    if(result)stored.add(result)
    cache.set(cacheKey,result)
    return result
  }
  const t=safeBody(parsed.body)
  for(const img of t.content.querySelectorAll('img')){
    const src=img.getAttribute('src'),lazy=img.getAttribute('data-src')||img.getAttribute('data-original')
    const sources=lazy&&(!src||src.startsWith('data:')||src.startsWith('http'))?[lazy,src]:[src,lazy]
    const local=await resolveImage(sources[0])||await resolveImage(sources[1])
    img.removeAttribute('data-src')
    img.removeAttribute('data-original')
    if(local)img.setAttribute('src',local)
    else{failed.add(lazy||src);img.setAttribute('src',safeURL(lazy||src)||'')}
  }
  let draft=md?.trim()||convert.turndown(t.innerHTML)
  if(md){
    let output='',pos=0
    for(const m of draft.matchAll(mdImage)){
      const src=m[2]
      const local=await resolveImage(src,job.mdBase)
      if(!local)failed.add(src)
      output+=draft.slice(pos,m.index)+m[1]+(local||src)+m[3]
      pos=m.index+m[0].length
    }
    draft=output+draft.slice(pos)
  }
  if(!draft.trim()&&!t.content.querySelector('img'))throw Error('没有可编辑正文')
  if(html)draft=preserveTypography(t.content,preserveFrames(t.content,draft))
  const preview=html?t.innerHTML:displayHTML(marked.parse(draft))
  return api('create',{key,title,account,author:parsed.author,url,date,html,md,draft,preview,missing:failed.size,images:stored.size})
}
let busy=false,stop=false,clipHTML=''
$('clip').onpaste=e=>{clipHTML=e.clipboardData.getData('text/html')}
$('clip').oninput=e=>{if(e.inputType!=='insertFromPaste')clipHTML=''}
$('stop').onclick=()=>{stop=true}
async function run(jobs){
  if(busy)return
  if(!jobs.length){$('progress').textContent='请选择含 HTML 或 Markdown 的文件夹，或填写文章链接。';return}
  busy=true;stop=false
  const block=$('importer')
  block.querySelectorAll('button:not(#stop),input,textarea').forEach(n=>n.disabled=true)
  $('stop').hidden=false
  const fallback=$('fallback').value.trim()
  let count=0,skipped=0,trashed=0,missing=0,errors=[],first
  try{
    for(const [i,job] of jobs.entries()){
      if(stop)break
      $('progress').textContent='正在处理 '+(i+1)+' / '+jobs.length+'　'+job.title
      try{
        const result=await importOne(job,fallback)
        if(result.trashed){trashed++;continue}
        if(result.duplicate)skipped++
        else{count++;missing+=result.missing}
        first??=result.id
      }catch(e){errors.push(job.title+' · '+e.message)}
    }
    $('progress').textContent=(stop?'已停止。':'')+'新增 '+count+' 篇，跳过重复 '+skipped+' 篇，失败 '+errors.length+' 篇。'+(missing?'有 '+missing+' 张图片未归档。':'')+(trashed?'\n另有 '+trashed+' 篇已在回收站，请从「批量清除 → 回收站」恢复。':'')+'\n'+errors.join('\n')
    if(first){
      await reload()
      if(!dirty){reset();await openArticle(first)}
      if(jobs[0].manualTitle){
        for(const id of ['clip','clipTitle','clipUrl'])$(id).value=''
        clipHTML=''
      }
      if(jobs[0].remote&&!errors.length)$('links').value=''
    }
  }finally{
    busy=false
    block.querySelectorAll('button,input,textarea').forEach(n=>n.disabled=false)
    $('stop').hidden=true
  }
}
$('importer').oncancel=e=>{if(busy)e.preventDefault()}
for(const [trigger,input] of [['folder','dir'],['files','multi']]){
  $(trigger).onclick=()=>$(input).click()
  $(input).onchange=()=>{importFiles([...$(input).files]);$(input).value=''}
}
$('fetch').onclick=()=>run([...new Set($('links').value.trim().split(/\s+/).filter(Boolean))].map(url=>({title:url,url,remote:true})))
$('links').oninput=()=>{
  const link=safeURL($('links').value.trim().split(/\s+/)[0])
  $('openSource').hidden=!link.startsWith('https://mp.weixin.qq.com/s')
  $('openSource').href=link
}
$('links').oninput()
$('openSource').onclick=()=>{$('clipUrl').value=$('openSource').href}
$('paste').onclick=()=>{
  const title=$('clipTitle').value.trim()
  if(!title||!($('clip').value.trim()||clipHTML)){$('progress').textContent='请填写标题并粘贴正文';return}
  run([{title,manualTitle:title,url:$('clipUrl').value.trim(),html:clipHTML||undefined,md:clipHTML?undefined:$('clip').value}])
}
for(const n of document.querySelectorAll('.close'))n.onclick=()=>n.closest('dialog').close()
for(const n of document.querySelectorAll('.import'))n.onclick=()=>{$('progress').textContent='';$('importer').showModal()}
$('help').onclick=$('how').onclick=()=>$('guide').showModal()

let records=[],current,dirty=false,saving,delay,order=-1,selection=0,undo
function accounts(){
  const active=$('account').value
  $('account').replaceChildren(new Option('全部公众号',''),...[...new Set(records.map(r=>r.account))].sort().map(x=>new Option(x,x)))
  $('account').value=active
  if($('account').selectedIndex<0)$('account').selectedIndex=0
}
async function reload(){
  records=await api('list')
  accounts()
  drawList()
}
function reset(){
  for(const name of ['query','account','state','month'])$(name).value=''
  drawList()
}
function filteredArticles(){
  const q=$('query').value.trim().toLowerCase()
  return records.filter(r=>(!$('state').value||r.status===$('state').value)&&
    (!$('account').value||r.account===$('account').value)&&r.date.startsWith($('month').value)&&
    [r.title,r.author,r.account].join(' ').toLowerCase().includes(q))
    .sort((a,b)=>order*(a.date.localeCompare(b.date)||a.created-b.created))
}
function drawList(){
  const rows=filteredArticles()
  $('count').textContent=rows.length
  $('list').replaceChildren()
  for(const r of rows){
    const button=el('button','',current?.id===r.id?'active':'')
    const line=el('div','','row')
    line.append(el('small',r.account+(r.date?' · '+r.date:'')),el('small',r.status))
    button.append(el('b',r.title),line)
    button.onclick=()=>openArticle(r.id)
    $('list').append(button)
  }
  if(!rows.length)$('list').append(el('p',records.length?'没有符合条件的文章':'尚未导入文章'))
}
for(const name of ['query','account','state','month'])$(name).oninput=drawList
$('reset').onclick=reset
$('order').onclick=()=>{order*=-1;$('order').textContent=order===1?'日期 ↑':'日期 ↓';drawList()}

const manager=$('manager')
let inTrash=false,choices=[],managing=false
const unclassified=r=>r.account==='未分类'&&r.status==='未编辑'
const pickedArticles=()=>choices.filter(c=>c.box.checked).map(c=>c.article)
function updatePicked(){
  const picked=pickedArticles()
  const edited=picked.filter(r=>r.status!=='未编辑').length
  $('pickAll').checked=!!choices.length&&picked.length===choices.length
  $('pickAll').indeterminate=!!picked.length&&picked.length<choices.length
  $('movePicked').disabled=!picked.length
  $('picked').textContent='已选 '+picked.length+' 篇'
  if(edited&&!inTrash)$('picked').append(el('strong','，含已编辑或已发布 '+edited+' 篇'))
}
function renderChoices(rows){
  $('manageTitle').textContent=inTrash?'回收站':'批量清除'
  $('switchTrash').textContent=inTrash?'返回清除':'回收站'
  $('manageHint').textContent=inTrash?'这里列出所有已清除的文章。恢复后会保留原来的编辑稿、图片和状态。':
    '这里只列出左侧筛选结果。清除后可从回收站恢复，原文件和图片都会保留。'
  $('pickUnknown').hidden=inTrash
  const count=rows.filter(unclassified).length
  $('pickUnknown').textContent='选中未分类且未编辑（'+count+'）'
  $('pickUnknown').disabled=!count
  $('pickTotal').textContent=rows.length+' 篇'
  $('pickAll').disabled=!rows.length
  $('movePicked').textContent=inTrash?'恢复所选':'移入回收站'
  $('movePicked').className=inTrash?'primary':'danger'
  const list=$('pickList')
  list.replaceChildren()
  choices=rows.map(article=>{
    const label=el('label',''),box=el('input',''),description=el('span',article.title)
    box.type='checkbox'
    box.onchange=updatePicked
    description.append(el('small',[article.account,article.date,article.status].filter(Boolean).join(' · ')))
    label.append(box,description)
    list.append(label)
    return {box,article}
  })
  if(!rows.length)list.append(el('p',inTrash?'回收站为空':'当前列表没有文章'))
  list.scrollTop=0
  updatePicked()
}
async function manageAction(action){
  if(managing)return
  managing=true
  manager.inert=true
  $('manageError').hidden=true
  try{await action()}catch(e){
    $('manageError').textContent=e.message
    $('manageError').hidden=false
  }finally{managing=false;manager.inert=false}
}
manager.oncancel=e=>{if(managing)e.preventDefault()}
$('manage').onclick=()=>{
  ++selection
  manager.showModal()
  inTrash=false
  renderChoices([])
  manageAction(async()=>{
    if(!await flush())throw Error('编辑稿尚未保存，请关闭窗口并检查保存状态。')
    renderChoices(filteredArticles())
  })
}
$('switchTrash').onclick=()=>manageAction(async()=>{
  const rows=inTrash?filteredArticles():await api('trash')
  inTrash=!inTrash
  renderChoices(rows)
})
$('pickAll').onchange=()=>{
  for(const c of choices)c.box.checked=$('pickAll').checked
  updatePicked()
}
$('pickUnknown').onclick=()=>{
  for(const c of choices)c.box.checked=unclassified(c.article)
  updatePicked()
}
$('movePicked').onclick=()=>manageAction(async()=>{
  const picked=pickedArticles()
  if(!picked.length)return
  const edited=picked.filter(r=>r.status!=='未编辑').length
  if(!inTrash&&!confirm('确定将所选 '+picked.length+' 篇文章移入回收站？'+
    (edited?'其中有 '+edited+' 篇已编辑或已发布。':'')+'可在「批量清除 → 回收站」恢复。'))return
  const items=picked.map(({id,revision})=>({id,revision}))
  await api('trash',{items,restore:inTrash})
  await reload()
  await selectRemaining()
  manager.close()
  toast(inTrash?'已恢复 '+items.length+' 篇文章':'已将 '+items.length+' 篇文章移入回收站')
})
$('deleteArticle').onclick=async()=>{
  if(!current||busy)return
  if(!confirm('永久删除《'+current.title+'》？\n\n将删除本机文章库中该页面的整个文件夹，包括原文、草稿、图片副本和其他文件。此操作无法撤销。\n\n导入来源和共享图片库会保留。'))return
  ++selection
  document.body.inert=true
  try{
    if(!await flush())return
    const {id,revision,created}=current
    await api('delete',{id,revision,created})
    records=records.filter(r=>r.id!==id)
    accounts()
    drawList()
    await selectRemaining()
    toast('已永久删除页面及其本地文件夹')
  }catch(e){toast(e.message)}
  finally{document.body.inert=false}
}
async function selectRemaining(){
  if(!records.some(r=>r.id===current?.id)){
    current=undo=null
    $('desk').hidden=true
    $('empty').hidden=true
    $('draft').value=''
    $('pageImages').replaceChildren()
    $('original').srcdoc=''
    previewBody.replaceChildren()
    if(records.length){
      if(!filteredArticles().length)reset()
      await openArticle(filteredArticles()[0].id)
    }else $('empty').hidden=false
  }
}
function details(){
  $('title').textContent=current.title
  $('title').title=current.title
  $('meta').textContent=[current.account,current.author,current.date].filter(Boolean).join('  /  ')
  $('status').value=current.status
  $('pics').textContent=current.pdfCount?current.images+' 页 PDF':current.missing?current.missing+' 张未归档':current.images+' 张图'
}
// For image-only drafts, load the files directly. A dialog closing while a
// sandboxed srcdoc navigates can otherwise leave the pane completely empty.
function previewPages(root){
  if(root.textContent.trim()||root.querySelector(':not(img,p,br)'))return false
  const images=Array.from(root.querySelectorAll('img'))
  if(!images.length||images.some(img=>!localImg.test(img.getAttribute('src'))))return false
  const pane=$('pageImages')
  pane.replaceChildren(...images.map((source,i)=>{
    const img=new Image()
    const path='/'+source.getAttribute('src')
    if(current.pdfCount&&i>=4)img.loading='lazy'
    img.alt='第 '+(i+1)+' 张图片'
    img.style.width=source.style.width
    img.onerror=()=>{
      const retry=el('button',img.alt+'加载失败，点击重试')
      retry.onclick=()=>{
        retry.replaceWith(img)
        img.src=path
      }
      img.replaceWith(retry)
    }
    img.src=path
    return img
  }))
  pane.scrollTop=0
  return true
}
// Keep a single document for draft previews. Isolate article styles from the editor.
const previewRoot=$('render').attachShadow({mode:'open'})
const previewBody=document.createElement('article')
previewBody.id='previewBody'
previewRoot.append(el('style','#previewBody'+articleStyle),previewBody)
function mode(view){
  const body=view&&articleBody(true).t
  const pages=view&&previewPages(body.content)
  if(view&&!pages){
    previewBody.replaceChildren(displayBody(body).content)
  }
  $('draft').hidden=view
  $('render').hidden=!view||pages
  $('pageImages').hidden=!pages
  if(!pages)$('pageImages').replaceChildren()
  $('edit').classList.toggle('on',!view)
  $('view').classList.toggle('on',view)
  if(view&&!pages)$('render').scrollTop=0
}
$('edit').onclick=()=>mode(false)
$('view').onclick=()=>mode(true)
function countWords(){$('words').textContent=current.draft.replace(/\s/g,'').length+' 字符'}
async function openArticle(id){
  const ticket=++selection
  try{
    if(!await flush())return
    const data=await api(id)
    if(ticket!==selection||dirty)return
    current=data
    $('empty').hidden=true
    $('desk').hidden=false
    $('draft').value=current.draft
    $('draft').scrollTop=0
    const original=articleBody(false).t
    if(current.pdfCount)original.content.querySelectorAll('img').forEach((img,i)=>{if(i>=4)img.loading='lazy'})
    $('original').srcdoc=frame(original)
    $('saved').textContent='已保存到本机'
    $('undo').disabled=true
    details();countWords();drawList();mode(!!current.pdfCount)
  }catch(e){toast(e.message)}
}
async function flush(){
  clearTimeout(delay)
  if(saving)await saving
  while(dirty){
    dirty=false
    const {preview,initial,hosted,...update}=current
    saving=api('save',update)
    try{
      const info=await saving
      current.revision=info.revision
      records=records.map(r=>r.id===info.id?info:r)
      accounts();drawList()
      if(!dirty)$('saved').textContent='已保存到本机'
    }catch(e){
      $('saved').textContent='保存失败'
      dirty=true;toast(e.message);return false
    }finally{saving=null}
  }
  return true
}
function changed(){
  dirty=true
  $('saved').textContent='正在保存…'
  clearTimeout(delay)
  delay=setTimeout(flush,400)
}
window.onbeforeunload=e=>{if(dirty||saving||busy){e.preventDefault();e.returnValue=true}}
$('draft').oninput=()=>{
  current.draft=$('draft').value
  if(current.status==='未编辑')$('status').value=current.status='已编辑'
  countWords();changed()
}
$('status').onchange=()=>{current.status=$('status').value;changed();flush()}
function imageFolder(article,open){
  return api('image-folder',{id:article.id,revision:article.revision,open})
}
$('imageFolder').onclick=async()=>{
  const article=current
  $('imageFolder').disabled=true
  try{
    if(!await flush()||current!==article)return
    const result=await imageFolder(article,true)
    if(!result.opened){
      prompt('请复制图片路径，粘贴到文件资源管理器地址栏打开',result.folder)
      return
    }
    toast('已打开 '+result.count+' 张'+(result.processed?'去水印图片':'编辑稿图片')+'，从 01 开始编号。')
  }catch(e){toast(e.message)}
  finally{$('imageFolder').disabled=false}
}
const fields=['title','account','author','date','url']
$('details').onclick=()=>{
  for(const key of fields)$('metaForm').elements.namedItem(key).value=current[key]
  $('location').textContent='本地目录：文章库 / '+current.id
  $('info').showModal()
}
$('metaForm').onsubmit=e=>{
  e.preventDefault()
  const data=Object.fromEntries(new FormData(e.target))
  if(!data.title.trim()||!data.account.trim())return
  Object.assign(current,data)
  details();changed();$('info').close();flush()
}
function replaceDraft(text,showEditor=true){
  undo=current.draft
  $('undo').disabled=false
  $('draft').value=text
  $('draft').oninput()
  if(showEditor)mode(false)
}
$('undo').onclick=()=>{replaceDraft(undo);$('undo').disabled=true}
$('restore').onclick=()=>{if(confirm('用导入时的初稿替换当前编辑稿？'))replaceDraft(current.initial)}
async function isQR(src){
  const img=new Image()
  img.src='/'+src
  try{
    await img.decode()
    const canvas=document.createElement('canvas')
    const scale=Math.min(1,800/Math.max(img.width,img.height))
    const w=canvas.width=Math.round(img.width*scale),h=canvas.height=Math.round(img.height*scale)
    const ctx=canvas.getContext('2d')
    ctx.drawImage(img,0,0,w,h)
    return !!jsQR(ctx.getImageData(0,0,w,h).data,w,h)
  }catch{return false}
}
$('clean').onclick=async()=>{
  const box=$('candidates')
  box.replaceChildren()
  $('review').showModal()
  $('apply').disabled=true
  $('apply').textContent='正在检查…'
  const text=current.draft,items=[]
  const add=(start,end,label,src)=>{
    const row=el('label','')
    const input=el('input','')
    input.type='checkbox'
    row.append(input,document.createTextNode(' '+label))
    if(src){const img=el('img','');img.src='/'+src;row.append(img)}
    box.append(row)
    items.push({input,start,end})
  }
  for(const m of text.matchAll(/^.+$/gm)){
    if(/扫码|长按识别|关注.{0,8}公众号|点击.{0,8}关注|点.{0,5}在看|商务合作|广告合作|转发.{0,6}朋友圈|添加.{0,4}微信|二维码/.test(m[0])){
      add(m.index,m.index+m[0].length,m[0]);continue
    }
    for(const image of m[0].matchAll(mdImage)){
      if(localImg.test(image[2])&&await isQR(image[2]))add(m.index+image.index,m.index+image.index+image[0].length,'二维码 ',image[2])
      if(!$('review').open)return
    }
  }
  if(!items.length)box.append(el('p','未找到可识别的推广行或二维码。'))
  $('apply').textContent='移除所选'
  $('apply').disabled=!items.length
  $('apply').onclick=()=>{
    let result=text
    for(const it of items.reverse())if(it.input.checked)result=result.slice(0,it.start)+result.slice(it.end)
    if(result!==text)replaceDraft(result)
    $('review').close()
  }
}
function richHTML(isDraft){
  const {t,wechat}=articleBody(isDraft)
  if(isDraft&&!wechat){
    const styles={p:'margin:16px 0;line-height:1.85',h2:'color:#146951;border-left:4px solid #146951;padding-left:12px',blockquote:'background:#f1f5f3;padding:10px 15px;margin:14px 0',pre:'white-space:pre-wrap;background:#f4f6f5;padding:14px',td:'border:1px solid #ccc;padding:6px',th:'border:1px solid #ccc;padding:6px'}
    for(const [tag,style] of Object.entries(styles))for(const n of t.content.querySelectorAll(tag))n.style.cssText=style
  }
  const images=[...t.content.querySelectorAll('img')].map(n=>[n,n.getAttribute('src')])
  return Promise.all(images.map(async([img,src])=>{
    if(localImg.test(src)){
      const r=await fetch('/'+src)
      if(!r.ok)throw Error('图片读取失败')
      const blob=await r.blob()
      img.src=await new Promise((resolve,reject)=>{
        const reader=new FileReader()
        reader.onload=()=>resolve(reader.result)
        reader.onerror=reject
        reader.readAsDataURL(blob)
      })
      img.style.maxWidth='100%'
    }else img.replaceWith(document.createTextNode('〔请补图〕'))
  })).then(()=>t.innerHTML)
}
async function copy(format){
  try{
    if(format==='md')await navigator.clipboard.writeText(formattedMarkdown())
    else{
      const html=richHTML(format==='draft')
      const blob=(s,type)=>new Blob([s],{type})
      await navigator.clipboard.write([new ClipboardItem({
        'text/html':html.then(s=>blob(s,'text/html')),
        'text/plain':html.then(s=>blob(safeBody(s).content.textContent,'text/plain'))
      })])
    }
    toast(format==='md'&&current.images?'已复制本地路径。在网页排版请使用「复制到 MDNice」。':'已复制'+(current.images||current.missing?'。跨站粘贴后请检查图片，必要时重新上传。':''))
  }catch(e){toast('复制失败，请检查浏览器剪贴板权限或手动复制。')}
}
$('rich').onclick=()=>copy('original')
$('formatted').onclick=()=>copy('draft')
$('copy').onclick=()=>copy('md')
const niceFiles=/images\/[a-f0-9]{32}\.(?:png|jpg|gif|webp|avif|bmp)\b/g
function niceSource(article){
  const source=safeBody(article.preview)
  if(!hasWechatLines(source.content))return formattedMarkdown(source.content,article)
  // MDNice applies its own heading theme to # lines, even to blank spacers.
  const {t}=articleBody(true,article,source)
  const box=t.content.firstElementChild
  for(const heading of box.querySelectorAll('h1,h2,h3,h4,h5,h6')){
    const p=document.createElement('p')
    p.style.textAlign=heading.style.textAlign
    p.append(...heading.childNodes)
    heading.replaceWith(p)
  }
  for(const p of box.querySelectorAll('p')){
    const align=p.style.textAlign||'justify'
    p.style.cssText='margin:0;padding:0;font-size:16.5px;line-height:25.5px;font-weight:400;color:#191919'
    p.style.textAlign=align
  }
  // Blank lines terminate Markdown HTML blocks. Preserve literal code newlines.
  return t.innerHTML.replace(/<pre\b[^>]*>[\s\S]*?<\/pre>|\n[ \t]*\n+/gi,
    part=>part.startsWith('<')?part.replaceAll('\n','&#10;'):'\n')
}
function niceDraft(article=current){
  const text=niceSource(article)
  const files=new Set(text.match(niceFiles)||[])
  const missing=[...files].filter(s=>!article.hosted?.[s])
  return {count:files.size,missing:missing.length,text:missing.length?'':text.replace(niceFiles,s=>article.hosted[s])}
}
function refreshNice(){
  const {missing,count}=niceDraft()
  $('niceCount').textContent='本地图片已匹配 '+(count-missing)+' / '+count+' 张。'+(missing?'还需上传 '+missing+' 张。':'可复制到 MDNice。')
  $('niceSetup').hidden=!missing
  $('niceCopy').hidden=!!missing
  $('niceFolderBox').hidden=true
}
async function copyNice(){
  const {text,missing}=niceDraft()
  if(missing){
    $('niceInput').value=''
    $('niceState').textContent=''
    refreshNice()
    $('niceDialog').showModal()
    return
  }
  try{
    await navigator.clipboard.writeText(text)
    $('niceDialog').close()
    toast('已复制 MDNice 稿，请粘贴到左侧编辑区。'+(current.missing?'原文有未归档图片，请检查。':''))
  }catch{
    if($('niceDialog').open)$('niceState').textContent='复制失败，请检查剪贴板权限。'
    else toast('复制失败，请检查剪贴板权限。')
  }
}
async function niceAction(action){
  const urls=[...new Set($('niceInput').value.match(/https:\/\/files\.mdnice\.com\/user\/\d+\/[\w-]+\.(?:png|jpe?g|webp|gif|bmp|avif)\b/gi)||[])]
  const status=$('niceState'),article=current
  if(action==='match'&&!urls.length){status.textContent='没有识别到 files.mdnice.com 图片链接。';return}
  status.textContent=action==='match'?'正在核对图片内容…':'正在整理图片…'
  $('nicePrepare').disabled=$('niceMatch').disabled=true
  try{
    if(!await flush())throw Error('请先保存编辑稿。')
    const result=await api('mdnice',{id:article.id,action,urls})
    article.hosted=result.known
    if(article!==current)return
    refreshNice()
    if(result.folder){
      $('niceFolderBox').hidden=false
      $('niceFolder').value=result.folder
      status.textContent='已准备 '+result.count+' 张图。可将文件夹路径粘贴到上传窗口。'
    }else{
      status.textContent='本次匹配 '+(result.count||0)+' 张。'+(result.visual?'其中 '+result.visual+' 张通过画面比对匹配。':'')+
        (result.failed?result.failed+' 个链接无法读取或解码，请重试。':'')+
        (niceDraft().missing?'请确认上传的是当前编辑稿对应的图片，且未缩放或裁剪。':'')
    }
  }catch(e){status.textContent=e.message}
  finally{$('nicePrepare').disabled=$('niceMatch').disabled=false}
}
$('nice').onclick=$('niceCopy').onclick=copyNice
$('nicePrepare').onclick=()=>niceAction('prepare')
$('niceMatch').onclick=()=>niceAction('match')
$('nicePath').onclick=async()=>{
  try{await navigator.clipboard.writeText($('niceFolder').value);$('niceState').textContent='文件夹路径已复制。'}
  catch{$('niceFolder').select();$('niceState').textContent='请按 Ctrl+C 复制路径。'}
}
async function embedPageImage(pdf,src){
  const res=await fetch('/'+src)
  if(!res.ok)throw Error('图片不存在')
  const blob=await res.blob()
  if(src.endsWith('.png'))return pdf.embedPng(await blob.arrayBuffer())
  if(src.endsWith('.jpg')){
    const bytes=await blob.arrayBuffer()
    // Preserve camera rotation when a JPEG has an EXIF orientation tag.
    if(!new TextDecoder('latin1').decode(bytes.slice(0,65536)).includes('Exif'))return pdf.embedJpg(bytes)
  }
  const bitmap=await createImageBitmap(blob)
  const canvas=document.createElement('canvas')
  canvas.width=bitmap.width
  canvas.height=bitmap.height
  canvas.getContext('2d').drawImage(bitmap,0,0)
  bitmap.close()
  const png=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'))
  canvas.width=0
  return pdf.embedPng(await png.arrayBuffer())
}
$('exportPdf').onclick=()=>{
  if(!current||busy)return
  ++selection
  const article=current,dialog=$('pdfOutput')
  const refs=Array.from(articleBody(true).t.content.querySelectorAll('img'),img=>img.getAttribute('src'))
  const local=refs.filter(src=>localImg.test(src))
  const processed=local.filter(src=>article.imageSources?.[src])
  const selected=()=>$('pdfOnly').checked?processed:local
  const name=article.title.replace(/[\\/:*?"<>|]/g,'_')+'.pdf'
  $('pdfName').textContent=name
  $('pdfOnlyRow').hidden=!processed.length||processed.length===local.length
  $('pdfOnly').checked=false
  $('pdfOnly').onchange=()=>{
    $('pdfState').textContent='共 '+selected().length+' 页'+(refs.length>local.length?'，跳过 '+(refs.length-local.length)+' 张非本地图片':'')
  }
  $('pdfOnly').onchange()
  $('pdfDownload').disabled=!local.length
  if(!local.length)$('pdfState').textContent='编辑稿中没有可导出的本地图片'
  dialog.oncancel=e=>{if(busy)e.preventDefault()}
  dialog.showModal()
  $('pdfDownload').onclick=async()=>{
    const images=selected(),a4=$('pdfSize').value==='a4'
    busy=true
    dialog.inert=true
    let index=0
    try{
      $('pdfState').textContent='正在准备 PDF…'
      if(!window.PDFLib)await new Promise((resolve,reject)=>{
        const script=document.createElement('script')
        script.src='/pdf-lib.js'
        script.onload=resolve
        script.onerror=()=>reject(Error('请检查本地服务和 PDF 依赖'))
        document.head.append(script)
      })
      const pdf=await PDFLib.PDFDocument.create(),cache=new Map()
      pdf.setTitle(article.title)
      for(const src of images){
        $('pdfState').textContent='正在生成第 '+(++index)+' / '+images.length+' 页'
        if(!cache.has(src))cache.set(src,await embedPageImage(pdf,src))
        const img=cache.get(src)
        const size=a4?[...PDFLib.PageSizes.A4]:[img.width*.75,img.height*.75]
        if(a4&&img.width>img.height)size.reverse()
        const page=pdf.addPage(size)
        const {width,height}=img.scaleToFit(...size)
        page.drawImage(img,{width,height,x:(size[0]-width)/2,y:(size[1]-height)/2})
        await img.embed()
      }
      index=0
      $('pdfState').textContent='正在打包 PDF…'
      const link=el('a','')
      link.href=URL.createObjectURL(new Blob([await pdf.save()],{type:'application/pdf'}))
      link.download=name
      link.click()
      setTimeout(()=>URL.revokeObjectURL(link.href),60000)
      dialog.close()
      toast('已生成 '+images.length+' 页 PDF，请查看浏览器下载列表。')
    }catch(e){
      $('pdfState').textContent=index?'第 '+index+' 张图片读取失败，请检查原图。':'导出失败：'+e.message
    }finally{busy=false;dialog.inert=false}
  }
}
$('export').onclick=()=>{
  const a=el('a','')
  a.download=current.title.replace(/[\\/:*?"<>|]/g,'_')+'.md'
  a.href=URL.createObjectURL(new Blob([formattedMarkdown()],{type:'text/markdown'}))
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),2000)
  if(current.images)toast('图片在文章库的 images 目录中，请连同该目录使用。')
}
async function init(){
  await reload()
  if(records.length)await openArticle(records[0].id)
  else $('empty').hidden=false
}
init().catch(e=>toast(e.message))
