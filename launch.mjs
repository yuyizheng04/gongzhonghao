import {execFile} from 'node:child_process'
import {setTimeout as wait} from 'node:timers/promises'
const url='http://127.0.0.1:17635/'
for(let i=0;i<24;i++){
  await wait(250)
  try{
    if(!(await (await fetch(url)).text()).includes('拾页 · 公众号素材库'))continue
    execFile('explorer.exe',[url])
    break
  }catch{}
}
