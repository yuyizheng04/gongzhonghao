'use strict'

// The page image, the magnified comparison and the saved PNG use the same
// source-pixel coordinates. Keep normalized coordinates between pages.
;(()=>{
  const dialog=$('wm'),canvas=$('wmCanvas'),status=$('wmStatus')
  const preset={x0:.572,y0:.960,x1:.979,y1:.986}
  const landscape={x0:.61,y0:.918,x1:.978,y1:.974}
  const inputSrc=src=>$('wmOriginal').checked&&current.imageSources?.[src]||src
  let pages=[],index=0,photo,area,anchor,request=0,running=false
  const selected=()=>pages.filter(p=>p.checked)
  const redMode=()=>$('wmMethod').value==='red'
  const note='原图保留。处理后点「打开图片路径」查看从 01 编号的图片。'
  function bounds(img){
    const w=img.naturalWidth,h=img.naturalHeight
    if(redMode())return {x:0,y:0,width:w,height:h}
    const box=area||(w>h?landscape:preset)
    const x=Math.min(w-1,Math.round(w*box.x0)),y=Math.min(h-1,Math.round(h*box.y0))
    return {x,y,width:Math.max(1,Math.round(w*box.x1)-x),height:Math.max(1,Math.round(h*box.y1)-y)}
  }
  const radius=w=>Math.min(80,Math.max(12,Math.round(w*.17)))
  // Estimate each scanline separately so horizontal table borders stay sharp.
  function repair(ctx,x,y,w,h,threshold){
    const r=radius(w),left=Math.max(0,x-r),top=Math.max(0,y-1)
    const stride=Math.min(ctx.canvas.width,x+w+r)-left
    const rows=Math.min(ctx.canvas.height,y+h+1)-top
    const patch=ctx.getImageData(left,top,stride,rows),pixels=patch.data
    const hist=new Int32Array(256),sums=new Int32Array(768)
    const luma=i=>(pixels[i]+2*pixels[i+1]+pixels[i+2])>>2
    for(let row=y-top;row<y-top+h;row++){
      hist.fill(0);sums.fill(0)
      let count=0
      function sample(col,sign){
        // On wide selections keep the white page margin out of the palette.
        if(col<0||col>=stride||(w>=100&&(col<start||col>=start+w)))return
        const i=(row*stride+col)*4,v=luma(i)
        if(pixels[i+3]<250||v<threshold)return
        count+=sign
        hist[v]+=sign
        for(let k=0;k<3;k++)sums[v*3+k]+=sign*pixels[i+k]
      }
      const start=x-left
      for(let j=start-r;j<start+r;j++)sample(j,1)
      const out=pixels.slice(row*stride*4,(row+1)*stride*4)
      for(let col=start;col<start+w;col++){
        sample(col+r,1)
        if(col>start)sample(col-r-1,-1)
        const i=(row*stride+col)*4,v=luma(i)
        if(count<5||pixels[i+3]<250||Math.min(pixels[i],pixels[i+1],pixels[i+2])<threshold||
           Math.max(pixels[i],pixels[i+1],pixels[i+2])-Math.min(pixels[i],pixels[i+1],pixels[i+2])>32)continue
        let target=255,n=0
        while(target>0&&(n+=hist[target])<count*.22)target--
        if(target-v<6)continue
        // Keep the antialiased fringe of dark text, including above the selection.
        let ink=false
        for(let a=Math.max(0,row-1);a<=Math.min(rows-1,row+1)&&!ink;a++)
          for(let b=Math.max(0,col-1);b<=Math.min(stride-1,col+1);b++)
            if(luma((a*stride+b)*4)<Math.min(125,threshold)){ink=true;break}
        if(ink)continue
        for(let k=0;k<3;k++)out[col*4+k]=sums[target*3+k]/hist[target]
      }
      pixels.set(out,row*stride*4)
    }
    ctx.putImageData(patch,left,top,x-left,y-top,w,h)
  }
  // The diagonal stays fixed relative to paper width, even on cropped pages.
  function cleanRed(ctx,w,h){
    const image=ctx.getImageData(0,0,w,h),d=image.data
    const start=Math.round(1.23*w),end=Math.round(1.44*w)
    let inside=0,outside=0
    for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i+=4){
      const r=d[i],g=d[i+1],b=d[i+2]
      if(r<150||r-g<20||r-b<15||Math.abs(g-b)>18)continue
      if(x+y>=start&&x+y<=end)inside++
      else outside++
    }
    if(inside<w*w*.0008||outside>inside*.12)return false
    for(let y=0;y<h;y++)for(let x=Math.max(0,start-y);x<Math.min(w,end-y+1);x++){
      const i=(y*w+x)*4,r=d[i],g=d[i+1],b=d[i+2],red=r-(g+b)/2
      if(red<4||red>76||Math.abs(g-b)>18||d[i+3]!==255)continue
      // Red ink darkens green and blue most. Recover paper from red,
      // retaining the luminance of black type under the translucent ink.
      let value=Math.max(0,r-red*(255-r)/180)
      if(r>=179){
        let nearInk=false
        for(let dy=-2;dy<=2&&!nearInk;dy++)for(let dx=-2;dx<=2;dx++){
          if(d[i+4*(dy*w+dx)]<158){nearInk=true;break}
        }
        value=nearInk?Math.min(255,value+red*.48):255
      }
      d[i]=d[i+1]=d[i+2]=value
    }
    ctx.putImageData(image,0,0)
    return true
  }
  function clean(ctx,x,y,w,h){
    if(redMode())return cleanRed(ctx,w,h)
    if($('wmMethod').value==='white'){
      ctx.fillStyle='#fff'
      ctx.fillRect(x,y,w,h)
      return
    }
    const threshold=Number($('wmThreshold').value)
    if($('wmMethod').value==='repair')return repair(ctx,x,y,w,h,threshold)
    const data=ctx.getImageData(x,y,w,h),rgba=data.data
    for(let i=0;i<rgba.length;i+=4){
      const r=rgba[i],g=rgba[i+1],b=rgba[i+2],lo=Math.min(r,g,b)
      if(lo>=threshold&&Math.max(r,g,b)-lo<=14)rgba[i]=rgba[i+1]=rgba[i+2]=255
    }
    ctx.putImageData(data,x,y)
  }
  function draw(){
    $('wmRange').hidden=redMode()||$('wmMethod').value==='white'
    $('wmPreset').hidden=redMode()
    $('wmRedHint').hidden=!redMode()
    if(!photo)return
    const {x,y,width,height}=bounds(photo),ctx=canvas.getContext('2d')
    ctx.clearRect(0,0,canvas.width,canvas.height)
    ctx.drawImage(photo,0,0)
    if(redMode()){
      const matched=cleanRed(ctx,width,height)
      const size=Math.min(360,width,height)
      const left=Math.min(width-size,Math.round(width*.67))
      const top=Math.max(0,Math.min(height-size,Math.round(width*1.34-left-size)))
      for(const id of ['wmBefore','wmAfter']){
        const crop=$(id)
        crop.width=crop.height=size
        crop.getContext('2d').drawImage(id==='wmBefore'?photo:canvas,-left,-top)
      }
      status.textContent=matched?'左侧为处理后预览，原图保留。':'未检测到匹配的斜向红印，将跳过此图。'
      return
    }
    status.textContent=note
    ctx.lineWidth=Math.max(1,2*canvas.width/canvas.clientWidth)
    ctx.fillStyle='rgba(4,126,85,0.12)'
    ctx.strokeStyle='#087953'
    ctx.fillRect(x,y,width,height)
    ctx.strokeRect(x,y,width,height)
    const pad=radius(width),vertical=Math.max(6,Math.floor(width*.055))
    const left=Math.max(0,x-pad),top=Math.max(0,y-vertical)
    for(const id of ['wmBefore','wmAfter']){
      const crop=$(id)
      crop.width=Math.min(canvas.width,x+width+pad)-left
      crop.height=Math.min(canvas.height,y+height+vertical)-top
      const c=crop.getContext('2d')
      c.drawImage(photo,-left,-top)
      if(id==='wmAfter')clean(c,x-left,y-top,width,height)
    }
    $('wmValue').value=$('wmThreshold').value
  }
  async function load(src){
    const img=new Image()
    img.src='/'+src
    await img.decode()
    if(img.naturalWidth*img.naturalHeight>24000000||Math.max(img.naturalWidth,img.naturalHeight)>16384)
      throw Error('图片尺寸过大，请取消勾选该图')
    return img
  }
  function update(){
    const picks=selected()
    $('wmCount').textContent='已选 '+picks.length+' / '+pages.length+' 张'
    $('wmApply').disabled=!picks.length||!photo||running
    $('wmRestore').hidden=!picks.some(p=>current.imageSources?.[p.src])
    $('wmPrev').disabled=index===0
    $('wmNext').disabled=index===pages.length-1
    pages.forEach((p,i)=>{
      p.box.checked=p.checked
      p.box.parentNode.classList.toggle('selected',i===index)
    })
  }
  async function show(i){
    if(running||!pages[i])return
    const ticket=++request
    if(pages[index].checked&&selected().length===1){
      pages[index].checked=false
      pages[i].checked=true
    }
    index=i
    anchor=null
    photo=null
    update()
    for(const c of [canvas,$('wmBefore'),$('wmAfter')])c.width=1
    $('wmPage').textContent='第 '+(i+1)+' 张'
    status.textContent='正在读取图片…'
    try{
      const img=await load(inputSrc(pages[i].src))
      if(ticket!==request)return
      photo=img
      canvas.width=img.naturalWidth
      canvas.height=img.naturalHeight
      $('wmPage').textContent+='　'+canvas.width+' × '+canvas.height
      status.textContent=note
      draw()
      update()
    }catch(e){if(ticket===request)status.textContent='图片无法预览。'+e.message}
  }
  function point(e){
    const r=canvas.getBoundingClientRect()
    const clamp=v=>Math.max(0,Math.min(1,v))
    return {x:clamp((e.clientX-r.left)/r.width),y:clamp((e.clientY-r.top)/r.height)}
  }
  canvas.onpointerdown=e=>{
    if(!photo||running||redMode()||e.button!==0||!e.isPrimary)return
    canvas.setPointerCapture(e.pointerId)
    anchor=point(e)
  }
  canvas.onpointermove=e=>{
    if(!anchor||!e.isPrimary)return
    const {x,y}=point(e)
    if(Math.abs(x-anchor.x)*canvas.width<2||Math.abs(y-anchor.y)*canvas.height<2)return
    area={x0:Math.min(anchor.x,x),y0:Math.min(anchor.y,y),x1:Math.max(anchor.x,x),y1:Math.max(anchor.y,y)}
    draw()
  }
  canvas.onpointerup=e=>{canvas.onpointermove(e);anchor=null}
  canvas.onpointercancel=()=>{anchor=null}
  $('wmPrev').onclick=()=>show(index-1)
  $('wmNext').onclick=()=>show(index+1)
  $('wmSingle').onclick=()=>{pages.forEach((p,i)=>p.checked=i===index);update()}
  $('wmAll').onclick=()=>{pages.forEach(p=>p.checked=true);update()}
  $('wmPreset').onclick=()=>{area=null;draw()}
  $('wmOriginal').onchange=()=>show(index)
  $('wmMethod').onchange=$('wmThreshold').oninput=draw
  $('watermark').onclick=()=>{
    const draft=current.draft
    pages=[]
    for(const match of draft.matchAll(mdImage)){
      const src=match[2]
      if(!localImg.test(src)||!/\.(png|jpg|bmp)$/.test(src))continue
      const start=match.index+match[1].length
      pages.push({src,start,end:start+src.length})
    }
    if(!pages.length){toast('编辑稿中未找到本地 PNG、JPG 或 BMP 图片。');return}
    index=0
    if(!$('draft').hidden&&$('draft').selectionStart>0){
      const at=pages.findIndex(p=>p.end>=$('draft').selectionStart)
      if(at>=0)index=at
    }
    $('wmPages').replaceChildren()
    pages.forEach((p,i)=>{
      const entry=el('div',''),box=el('input',''),button=el('button',String(i+1).padStart(2,'0'))
      box.type='checkbox'
      box.setAttribute('aria-label','选择第 '+(i+1)+' 张')
      button.title='预览第 '+(i+1)+' 张'
      p.box=box
      p.checked=i===index
      box.onchange=()=>{p.checked=box.checked;update()}
      button.onclick=()=>show(i)
      entry.append(box,button)
      $('wmPages').append(entry)
    })
    $('wmMethod').value='repair'
    $('wmOriginal').checked=true
    $('wmOriginalOption').hidden=!pages.some(p=>current.imageSources?.[p.src])
    $('wmThreshold').value='145'
    area=null
    dialog.showModal()
    show(index)
  }
  dialog.oncancel=e=>{if(running)e.preventDefault()}
  dialog.onclose=()=>{request++;photo=null;pages=[];canvas.width=1}
  async function output(img){
    const c=document.createElement('canvas')
    c.width=img.naturalWidth
    c.height=img.naturalHeight
    const ctx=c.getContext('2d')
    ctx.drawImage(img,0,0)
    const {x,y,width,height}=bounds(img)
    if(clean(ctx,x,y,width,height)===false)return null
    const png=await new Promise(resolve=>c.toBlob(resolve,'image/png'))
    c.width=1
    if(!png||png.size>24*1024*1024)throw Error('图片生成失败或超过 24 MB')
    return (await api('image',png)).src
  }
  async function apply(restore){
    const picks=selected()
    if(running||!picks.length)return
    const sources={...current.imageSources},outputs=new Map()
    const before=current.draft
    running=true
    dialog.setAttribute('aria-busy','true')
    dialog.querySelectorAll('button,input,select').forEach(n=>n.disabled=true)
    let changedCount=0
    try{
      if(!await flush())throw Error('请先解决编辑稿保存冲突')
      for(const [i,{src}] of picks.entries()){
        status.textContent='正在处理 '+(i+1)+' / '+picks.length+' 张…'
        if(outputs.has(src))continue
        const result=restore?sources[src]||src:(await output(await load(inputSrc(src))))||src
        outputs.set(src,result)
        if(!restore&&result!==src)sources[result]=sources[src]||src
      }
      let draft=before
      for(const {start,end,src} of picks.reverse()){
        const result=outputs.get(src)
        if(result===src)continue
        draft=draft.slice(0,start)+result+draft.slice(end)
        changedCount++
      }
      if(!changedCount){status.textContent=redMode()&&!restore?'所选图片未检测到匹配的斜向红印。':'所选图片没有变化，请检查选区和阈值。';return}
      current.imageSources=sources
      replaceDraft(draft,false)
      const saved=await flush()
      let message='已'+(restore?'还原':'处理')+changedCount+' 张图片，可点击「撤销」。'
      if(saved&&(!restore||Object.keys(sources).some(src=>draft.includes(src)))){
        try{
          const result=await imageFolder(current,false)
          if(result.processed)message+=' 去水印图片共 '+result.count+' 张，已从 01 编号。'
        }catch(e){message='编辑稿已保存，但图片编号失败。请点「打开图片路径」重试。'+e.message}
      }
      dialog.close()
      // Finish dismissing the modal before switching the preview surface.
      const article=current
      requestAnimationFrame(()=>{
        if(current!==article||current.draft!==draft)return
        try{mode(true)}catch(e){
          console.error(e)
          mode(false)
          toast('预览未能加载，已保留编辑稿。请重新点击预览。')
        }
      })
      if(saved)toast(message)
    }catch(e){status.textContent='未应用。'+e.message}
    finally{
      running=false
      dialog.removeAttribute('aria-busy')
      dialog.querySelectorAll('button,input,select').forEach(n=>n.disabled=false)
      update()
    }
  }
  $('wmApply').onclick=()=>apply(false)
  $('wmRestore').onclick=()=>apply(true)
})()
