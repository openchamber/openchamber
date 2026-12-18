import {createHash} from 'node:crypto';

async function prepare(target){
  const matches=[...document.querySelectorAll('[data-testid]')].filter(e=>e.dataset.testid===target&&e.checkVisibility({visibilityProperty:true,opacityProperty:true})&&e.getClientRects().length);
  if(matches.length!==1)return null;
  const el=matches[0],rect=el.getBoundingClientRect();
  const x=Math.max(0,Math.floor(rect.left)),y=Math.max(0,Math.floor(rect.top));
  const width=Math.min(innerWidth,Math.ceil(rect.right))-x,height=Math.min(innerHeight,Math.ceil(rect.bottom))-y;
  if(width<2||height<2)return null;
  const graphics='svg,img,canvas,video,[role=img]';
  // Tinted NSH images paint a mask on the target; their hidden img is only a loader.
  const children=[...el.querySelectorAll(graphics)].filter(e=>!e.parentElement?.closest(graphics)&&e.checkVisibility({visibilityProperty:true,opacityProperty:true})&&e.getClientRects().length);
  const nodes=!el.matches(graphics)&&!el.innerText?.trim()&&children.length?children:[el];
  const styles=nodes.map(e=>e.style.cssText);
  window.__galleryPaint=hidden=>{
    if(!el.isConnected||nodes.some(e=>!e.isConnected))return false;
    for(const [i,node] of nodes.entries()){
      node.style.cssText=styles[i];
      node.style.setProperty('transition','none','important');
      if(hidden)node.style.setProperty('opacity','0','important');
    }
    return el.dataset.testid===target;
  };
  return {x,y,width,height,scale:Math.min(1,640/Math.max(width,height))};
}

async function compare(images){
  const frames=[];
  for(const image of images){
    const bytes=Uint8Array.from(atob(image),c=>c.charCodeAt(0));
    const bitmap=await createImageBitmap(new Blob([bytes],{type:'image/png'}));
    const ctx=new OffscreenCanvas(bitmap.width,bitmap.height).getContext('2d');
    ctx.drawImage(bitmap,0,0);
    frames.push(ctx.getImageData(0,0,bitmap.width,bitmap.height).data);
    bitmap.close();
  }
  const [a,b,c]=frames;
  if(a.length!==b.length||a.length!==c.length)throw Error('Unstable crop');
  let changed=0;
  const colors=new Set();
  for(let i=0;i<a.length;i+=4){
    const delta=other=>Math.max(Math.abs(a[i]-other[i]),Math.abs(a[i+1]-other[i+1]),Math.abs(a[i+2]-other[i+2]));
    if(delta(c)<=2&&delta(b)>12){
      changed++;
      if(colors.size<64)colors.add(a[i]*65536+a[i+1]*256+a[i+2]);
    }
  }
  return {changed,colors:colors.size};
}
export function effect(r){
  return r?.changed>=10&&r.colors>=5&&[r.pixels,r.hidden,r.restored].every(v=>/^[0-9a-f]{16}$/.test(v))&&r.pixels!==r.hidden&&r.restored!==r.hidden;
}
export async function differential(c,r){
  const clip=await c.evaluate(`(${prepare})(${JSON.stringify(r.target)})`);
  if(!clip){r.reason='no unique visible target';return}
  const shot=async()=> (await c.call('Page.captureScreenshot',{format:'png',clip})).data;
  const a=await shot();
  if(!await c.evaluate('window.__galleryPaint(true)'))throw Error('Target replaced');
  const b=await shot();
  if(!await c.evaluate('window.__galleryPaint(false)'))throw Error('Target replaced');
  const restored=await shot();
  const sha=data=>createHash('sha256').update(Buffer.from(data,'base64')).digest('hex').slice(0,16);
  r.pixels=sha(a);r.hidden=sha(b);r.restored=sha(restored);
  Object.assign(r,await c.evaluate(`(${compare})(${JSON.stringify([a,b,restored])})`));
  if(!effect(r))r.reason='no pixel effect';
}
