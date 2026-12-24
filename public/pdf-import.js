'use strict'
;(()=>{
  const dialog=$('pdfDialog'),progress=$('pdfProgress'),files=[]
  const title=file=>file.name.replace(/\.pdf$/i,'').trim()||'未命名 PDF'
  let cancel=false
  function render(){
    $('pdfList').replaceChildren(...files.map((file,i)=>{
      const row=el('div','','row')
      row.append(el('span',(i+1)+'. '+file.name))
      for(const [name,offset] of [['上移',-1],['下移',1],['移除',0]]){
        const button=el('button',name)
        button.disabled=!files[i+offset]
        button.onclick=()=>{
          files.splice(i,1)
          if(offset)files.splice(i+offset,0,file)
          render()
        }
        row.append(button)
      }
      return row
    }))
    $('pdfStart').disabled=!files.length
    $('pdfStart').textContent=files.length>1&&$('pdfMode').value==='merge'?'合并为一个页面':'开始导入'
    $('pdfTitleRow').hidden=$('pdfMode').value!=='merge'
    $('pdfTitle').placeholder=files.length?title(files[0]):'默认使用第一个文件名'
  }
  function add(list){
    if(busy)return
    const pdfs=[...list].filter(f=>/\.pdf$/i.test(f.name))
    progress.textContent=pdfs.length===list.length?'':'已跳过非 PDF 文件。'
    files.push(...pdfs)
    render()
  }
  for(const button of document.querySelectorAll('.pdfOpen'))button.onclick=()=>{
    $('pdfMode').value='merge'
    render()
    progress.textContent=''
    dialog.showModal()
  }
  $('pdfPick').onclick=()=>$('pdfFiles').click()
  $('pdfFiles').onchange=e=>{add(e.target.files);e.target.value=''}
  dialog.ondragover=e=>e.preventDefault()
  dialog.ondrop=e=>{e.preventDefault();add(e.dataTransfer.files)}
  $('pdfMode').onchange=render
  $('pdfClear').onclick=()=>{files.length=0;$('pdfTitle').value='';progress.textContent='';render()}
  $('pdfStop').onclick=()=>{cancel=true;progress.textContent='正在停止…'}
  dialog.oncancel=e=>{if(busy)e.preventDefault()}

  async function readPages(file,prefix){
    const pdf=await import('/pdf.js')
    pdf.GlobalWorkerOptions.workerSrc='/pdf.worker.js'
    const task=pdf.getDocument({data:await file.arrayBuffer(),isEvalSupported:false,
      cMapUrl:'/pdf-assets/cmaps/',cMapPacked:true,standardFontDataUrl:'/pdf-assets/standard_fonts/',
      wasmUrl:'/pdf-assets/wasm/',iccUrl:'/pdf-assets/iccs/'})
    task.onPassword=update=>update(new Error('请先解除 PDF 密码保护'))
    const canvas=document.createElement('canvas'),pages=[]
    try{
      const doc=await task.promise
      for(let n=1;n<=doc.numPages&&!cancel;n++){
        progress.textContent=prefix+'　第 '+n+' / '+doc.numPages+' 页'
        const page=await doc.getPage(n)
        const {width,height}=page.getViewport({scale:1})
        const viewport=page.getViewport({scale:Math.min(2400/Math.max(width,height),4)})
        canvas.width=Math.ceil(viewport.width)
        canvas.height=Math.ceil(viewport.height)
        await page.render({canvas,viewport,background:'white'}).promise
        const blob=await new Promise(ok=>canvas.toBlob(ok,'image/jpeg',.95))
        page.cleanup()
        if(!blob)throw Error('第 '+n+' 页渲染失败')
        if(!cancel)pages.push((await api('image',blob)).src)
      }
      return pages
    }catch(e){
      if(e.name==='PasswordException')throw Error('请先解除 PDF 密码保护')
      if(e.name==='InvalidPDFException')throw Error('PDF 损坏或格式无效')
      throw e
    }finally{canvas.width=0;await task.destroy()}
  }
  $('pdfStart').onclick=async()=>{
    if(busy||!files.length)return
    busy=true;cancel=false
    ++selection
    const merge=$('pdfMode').value==='merge'
    const groups=merge?[[...files]]:files.map(f=>[f])
    const errors=[],done=new Set()
    let added=0,duplicates=0,first,existing
    const controls=dialog.querySelectorAll('button:not(#pdfStop),input,select')
    controls.forEach(n=>n.disabled=true)
    $('pdfStop').hidden=false
    try{
      if(!await flush())throw Error('请先保存当前编辑稿。')
      for(const [i,group] of groups.entries()){
        if(cancel)break
        const name=(merge&&$('pdfTitle').value.trim())||title(group[0])
        try{
          if(group.reduce((sum,f)=>sum+f.size,0)>200*1024*1024)throw Error('文件总大小超过 200 MB，请分开导入')
          const form=new FormData(),pages=[]
          for(const [j,file] of group.entries()){
            const prefix=(i+j+1)+' / '+files.length+'　'+file.name
            progress.textContent=prefix+'　正在读取…'
            pages.push(...await readPages(file,prefix))
            if(cancel)break
            form.append('pdf',file)
          }
          if(cancel)break
          form.append('pages',JSON.stringify(pages))
          form.append('title',name)
          progress.textContent='正在保存 '+name+'…'
          const result=await api('pdf',form)
          if(result.trashed)throw Error('已在回收站，请从「批量清除」中恢复')
          if(result.duplicate){duplicates++;existing??=result.id}
          else{added++;first??=result.id}
          group.forEach(f=>done.add(f))
        }catch(e){errors.push(name+' · '+e.message)}
      }
      progress.textContent=(cancel?'已停止。':'')+'新建 '+added+' 篇，跳过重复 '+duplicates+' 篇。'+errors.map(s=>'\n'+s).join('')
      if(first||existing){
        await reload()
        reset()
        await openArticle(first||existing)
      }
      for(let i=files.length-1;i>=0;i--)if(done.has(files[i]))files.splice(i,1)
      if(!files.length){
        $('pdfTitle').value=''
        dialog.close()
        toast(progress.textContent)
      }
    }catch(e){progress.textContent=e.message}
    finally{
      busy=false
      controls.forEach(n=>n.disabled=false)
      $('pdfStop').hidden=true
      render()
    }
  }
})()
