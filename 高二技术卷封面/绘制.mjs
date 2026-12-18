/**
 * 从项目根目录执行 node 高二技术卷封面/绘制.mjs
 * 仅使用本机字体和矢量图形。修改 copy、色板或右侧插画后重新运行。
 */
import {writeFile} from 'node:fs/promises'
import {chromium} from 'playwright-core'
import {fileURLToPath} from 'node:url'
const copy={date:'26.11',term:'期中联考',line1:'浙里特色',line2:'高二技术卷',subjects:['信息技术','通用技术'],note:'含参考答案'}
const ink='#071d52',lemon='#ffdf41',mint='#6bf5dc',paper='#fffdf3'
const out=name=>fileURLToPath(new URL(name,import.meta.url))
const rep=(n,fn)=>Array.from({length:n},(_,i)=>fn(i)).join('')
const g=(tr,body,extra='')=>`<g transform="${tr}" ${extra}>${body}</g>`
const path=(d,fill='none',stroke=ink,sw=5,extra='')=>`<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" ${extra}/>`
const rect=(x,y,w,h,r,f,s='none',sw=0)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${f}" stroke="${s}" stroke-width="${sw}"/>`
const dot=(x,y,r,f,s='none',sw=0)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${f}" stroke="${s}" stroke-width="${sw}"/>`
const text=(x,y,t,size,fill,spacing=0,weight=900,extra='')=>`<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" letter-spacing="${spacing}" fill="${fill}" ${extra}>${t}</text>`
const star=(x,y,s,f)=>g(`translate(${x} ${y}) scale(${s})`,path('M0 -30 Q2 -3 25 0 Q2 3 0 30 Q-2 3 -25 0 Q-2 -3 0 -30Z',f,'none'))
const defs=`<defs>
 <linearGradient id="sky" x1="0" y1="1" x2="1" y2="0"><stop stop-color="#062984"/><stop offset=".58" stop-color="#0b49d7"/><stop offset="1" stop-color="#216dff"/></linearGradient>
 <linearGradient id="face" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#254c99"/><stop offset="1" stop-color="#091941"/></linearGradient>
 <linearGradient id="board" x1="0" y1="0" x2=".75" y2="1"><stop stop-color="#315af1"/><stop offset="1" stop-color="#103fc3"/></linearGradient>
 <pattern id="grid" width="38" height="38" patternUnits="userSpaceOnUse"><path d="M38 0H0V38" fill="none" stroke="#b2ebff" stroke-width="1.4" opacity=".26"/></pattern>
 <linearGradient id="fade"><stop stop-color="white" stop-opacity=".05"/><stop offset=".95" stop-color="white"/></linearGradient>
 <mask id="mesh"><rect width="100%" height="100%" fill="url(#fade)"/></mask>
 <pattern id="dots" width="13" height="13" patternUnits="userSpaceOnUse"><circle cx="4" cy="4" r="2" fill="#7acbff"/></pattern>
</defs>`
function background(w,h){
 return rect(0,0,w,h,0,'url(#sky)')+'<g mask="url(#mesh)">'+rect(0,0,w,h,0,'url(#grid)')+'</g>'
}
function traces(){
 const trace=(d,x,y)=>path(d,'none','#74caff',3.4)+dot(x,y,7,'#1456dd','#9edbff',3)
 return '<g opacity=".67">'+
 trace('M-15 244H85L135 194V122',135,122)+
 trace('M-34 270H99L160 209V160',160,160)+
 trace('M15 432H143L174 401H252',15,432)+
 trace('M38 466H165L201 430H246',38,466)+
 trace('M490 560H630L698 492H818',490,560)+
 trace('M565 590H639L704 525H815',565,590)+
 trace('M646 223H720L759 184H840',646,223)+'</g>'
}
function gearShape(n,r,outer){
 let pts=[]
 for(let i=0;i<n;i++){
  for(const [u,radius] of [[-.5,r],[-.29,r],[-.202,outer],[.202,outer],[.29,r]]){
   const angle=Math.PI*2*(i+u)/n
   pts.push([Math.cos(angle)*radius,Math.sin(angle)*radius].map(v=>v.toFixed(2)).join(' '))
  }
 }
 return 'M'+pts.join('L')+'Z'
}
function gear(){
 const teeth=gearShape(10,88,114)
 return g('translate(535 506) rotate(15)',g('translate(3 12)',path(teeth,'#118eb6',ink,7))+
   path(teeth,mint,ink,7)+dot(0,0,67,'none','#19bbba',4)+dot(0,0,45,'#1eb3bc',ink,7)+
   dot(0,4,37,'#1547c5',ink,3)+path('M-56 -33 Q-33 -75 16 -63','none','#e2fff8',5))
}
function chip(){
 const pins=rep(4,i=>g('rotate('+i*90+')',rep(6,k=>{
   let x=-80+32*k
   return rect(x-8,-139,16,39,4,'#ffbf21',ink,4)+path('M'+(x-3)+' -134v16','none','#fff8ac',3)
 })))
 const board=rep(4,i=>g('rotate('+i*90+')',
   path('M-48 -131 v-17l-19 -19 M-16 -131v-27 M16 -130v-23l17 -17 M49 -128v-12l19 -19','none','#418cff',3)+
   dot(-67,-167,5,paper,'#418cff',3)+dot(-16,-158,5,paper,'#418cff',3)+dot(33,-170,5,paper,'#418cff',3)+dot(68,-159,5,paper,'#418cff',3)))
 return g('translate(0 34)',board+pins+rect(-111,-102,222,220,26,'#222b59',ink,6)+rect(-111,-111,222,220,26,'url(#face)',ink,7)+
 rect(-91,-91,182,180,17,'url(#board)','#88caff',4)+dot(-71,-70,6,mint)+
 path('M-43 -29L-70 0L-43 29M43 -29L70 0L43 29','none',paper,15)+
 path('M14 -46L-14 46','none',lemon,15))
}
function sheet(){
 const outline='M-172 -250H111L193 -168V224Q193 250 167 250H-170Q-193 250 -193 227V-226Q-193 -250 -172 -250Z'
 const headers=rep(3,i=>rect(-151+20*i,-215,12,12,3,['#1646d7','#31b6e4','#ffb70f'][i]))+
 rect(-151,-188,176,11,5,ink)+rect(-151,-164,232,6,3,'#b3c6e4')
 const footer=rect(-150,211,168,6,3,'#aec4e4')+rect(25,211,41,6,3,'#aec4e4')
 return g('translate(329 348) rotate(10)',
 g('translate(13 23)',path(outline,'#081d61',ink,8))+
 g('translate(7 12)',path(outline,'#94caff',ink,6))+
 path(outline,paper,ink,7)+path('M111 -248V-187Q111 -168 130 -168H191Z','#b7dcff',ink,6)+
 headers+footer+chip())
}
function pencil(){
 return g('translate(597 230) rotate(29) scale(.9)',
 path('M-29 -160Q-29 -178 -11 -178H11Q29 -178 29 -160V136L0 211L-29 136Z',lemon,ink,7)+
 path('M-26 -108H-12V136H-26Z','#fff8a8','none')+
 path('M11 -108H26V136H11Z','#fe9a10','none')+
 path('M-29 -157Q-29 -178 -11 -178H11Q29 -178 29 -157V-137H-29Z','#ff746b',ink,6)+
 rect(-31,-138,62,32,4,'#bae7ff',ink,6)+path('M-20 -122h40','none','#5b91c2',3)+
 path('M-29 136L-13 126L0 136L13 126L29 136L0 211Z','#ffe1b7',ink,6)+
 path('M-11 182H11L0 211Z',ink,ink,4))
}
function art(){
 return dot(353,350,279,'#247bff')+
 dot(353,350,281,'none','#67bcff',2)+
 '<circle cx="353" cy="350" r="306" fill="none" stroke="#7fc7ff" stroke-width="2.2" stroke-dasharray="7 11"/>'+
 g('translate(55 91)',rect(0,0,105,110,0,'url(#dots)'),'opacity=".48"')+
 traces()+sheet()+pencil()+gear()+
 star(91,339,1.36,lemon)+star(556,71,.8,paper)+star(691,335,1.1,paper)+star(170,606,.85,mint)+
 dot(708,144,8,lemon)+dot(70,530,8,'none',mint,4)+dot(275,660,6,paper)
}
function heading(){
 return rect(0,0,162,62,12,lemon)+text(81,46,copy.date,44,ink,1,900,'text-anchor="middle" font-family="Arial" stroke="'+ink+'" stroke-width="1.1"')+
 text(189,46,copy.term,39,paper,4,750)+rep(3,i=>path('M'+(402+i*21)+' 13l-15 36','none',i===2?mint:'#63b7ff',7))
}
function big(t,y,size,color){
 return text(0,y+7,t,size,'#062571',-2,950)+text(0,y,t,size,color,-2,950,'stroke="'+color+'" stroke-width="1.3"')
}
function bottom(){
 return text(0,43,copy.subjects[0],40,paper,1,700)+path('M188 28h31M203.5 12.5v31','none',mint,6)+
 text(242,43,copy.subjects[1],40,paper,1,700)+
 path('M442 8V49','none','#81bffc',2.5)+
 g('translate(476 28)',dot(0,0,18,mint)+path('M-8 -1L-2 6L9 -6','none',ink,4.8))+
 text(509,43,copy.note,38,mint,1,750)
}
function build(square){
 const w=square?1080:1720,h=square?1080:720
 const body=square?
  g('translate(63 64) scale(.98)',heading())+g('translate(50 0)',big(copy.line1,318,154,paper)+big(copy.line2,498,154,lemon))+
  g('translate(427 490) scale(.85)',art())+g('translate(65 655)',text(0,0,copy.subjects[0],59,paper,2,850)+text(0,100,copy.subjects[1],59,paper,2,850)+path('M1 28H248','none',mint,4)+dot(19,196,19,mint)+path('M11 196L17 202L28 190','none',ink,5)+text(52,210,copy.note,39,mint,2,750)):
  g('translate(930 0)',art())+g('translate(100 76)',heading())+
  g('translate(87 0)',big(copy.line1,327,166,paper)+big(copy.line2,515,164,lemon))+
  g('translate(100 577)',bottom())
 return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="'Noto Sans SC','Microsoft YaHei',sans-serif" stroke-linecap="round" stroke-linejoin="round" text-rendering="geometricPrecision">${defs}${background(w,h)}${body}</svg>`
}
const browser=await chromium.launch({channel:'msedge',headless:true})
try{
 for(const square of [false,true]){
  const name=square?'高二技术卷-方形':'高二技术卷-横版'
  const svg=build(square)
  await writeFile(out(name+'.svg'),svg)
  const page=await browser.newPage({viewport:square?{width:1080,height:1080}:{width:1720,height:720},deviceScaleFactor:square?1:1.25})
  await page.setContent('<!doctype html><meta charset="utf-8"><style>*{margin:0}svg{display:block}</style>'+svg)
  await page.evaluate(()=>document.fonts.ready)
  console.log(name,await page.locator('text').evaluateAll(ts=>ts.map(t=>Math.round(t.getComputedTextLength()))))
  await page.screenshot({path:out(name+'.png')})
  if(!square){
   await page.locator('svg').evaluate(s=>{s.style.width='860px';s.style.height='360px'})
   await page.locator('svg').screenshot({path:out('预览.png'),scale:'css'})
  }
  await page.close()
 }
}finally{await browser.close()}
