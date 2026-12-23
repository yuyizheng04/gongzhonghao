import sharp from 'sharp'

export async function signature(input){
  const image=sharp(input,{limitInputPixels:24000000})
  const {format,width,height,pages}=await image.metadata()
  if(!['jpeg','png','webp','heif'].includes(format)||pages>1)return null
  const pixels=await image.flatten({background:'#fff'}).resize(256,256,{fit:'fill'})
    .toColourspace('srgb').raw().toBuffer()
  return {width,height,pixels}
}

export function samePicture(a,b){
  if(!a||!b||a.width!==b.width||a.height!==b.height)return false
  let total=0
  for(let i=0;i<a.pixels.length;i++){
    const delta=Math.abs(a.pixels[i]-b.pixels[i])
    // A small changed label can have a tiny mean error.
    if(delta>32)return false
    total+=delta
  }
  return total<=2.5*a.pixels.length
}
