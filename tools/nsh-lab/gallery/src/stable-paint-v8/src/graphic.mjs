import {createHash} from 'node:crypto';

async function prepare(target){
  const targets=()=>[...document.querySelectorAll('[data-testid]')].filter(e=>e.dataset.testid===target&&e.getClientRects().length);
  const snapshot=el=>{
    if(!el.isConnected)return null;
    const b=el.getBoundingClientRect();
    const chain=[];
    let moving=false;
    for(let n=el;n;n=n.parentElement){
      const c=getComputedStyle(n);
      chain.push([c.transform,n===el?null:c.opacity,c.visibility]);
      moving ||= n.getAnimations().some(a=>['running','pending'].includes(a.playState)&&
        (['opacity','transform','scale','translate','all'].includes(a.transitionProperty)||
          a.effect?.getKeyframes().some(k=>['opacity','transform','scale','translate'].some(p=>p in k))));
    }
    return {geometry:JSON.stringify([b.x,b.y,b.width,b.height,scrollX,scrollY,chain]),moving};
  };
  const start=performance.now();
  let el,previous,stable=0,rect;
  while(performance.now()-start<1600){
    await new Promise(requestAnimationFrame);
    const matches=targets();const candidate=matches.length===1?matches[0]:null;
    const s=candidate&&snapshot(candidate);
    if(s&&!s.moving&&candidate.checkVisibility({visibilityProperty:true,opacityProperty:true})){
      stable=el===candidate&&s.geometry===previous?stable+1:1;
      if(stable>=3){rect=candidate.getBoundingClientRect();break}
    }else stable=0;
    el=candidate;previous=s?.geometry;
  }
  if(!rect)return null;
  const x=Math.max(0,Math.floor(rect.left)),y=Math.max(0,Math.floor(rect.top));
  const width=Math.min(innerWidth,Math.ceil(rect.right))-x,height=Math.min(innerHeight,Math.ceil(rect.bottom))-y;
  if(width<2||height<2)return null;
  window.__galleryPaintStable=()=>{
    const matches=targets();const s=snapshot(el);
    return matches.length===1&&matches[0]===el&&s&&!s.moving&&s.geometry===previous;
  };
  window.__galleryPaintDelay=Math.round(performance.now()-start);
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
  if(!clip){r.reason='no stable unique visible target';return}
  r.settleMs=await c.evaluate('window.__galleryPaintDelay');
  const shot=async label=>{if(!await c.evaluate(`window.__paintFrameTrace?.shot(${JSON.stringify(label+'-before')},${JSON.stringify(clip)});window.__galleryPaintStable()`))throw Error('Paint target geometry changed before '+label);const data=(await c.call('Page.captureScreenshot',{format:'png',clip})).data;if(!await c.evaluate(`window.__paintFrameTrace?.shot(${JSON.stringify(label+'-after')},${JSON.stringify(clip)});window.__galleryPaintStable()`))throw Error('Paint target geometry changed during '+label);return data};
  const a=await shot("shown");
  if(!await c.evaluate('window.__galleryPaint(true)'))throw Error('Target replaced');
  const b=await shot("hidden");
  if(!await c.evaluate('window.__galleryPaint(false)'))throw Error('Target replaced');
  const restored=await shot("restored");
  const sha=data=>createHash('sha256').update(Buffer.from(data,'base64')).digest('hex').slice(0,16);
  r.pixels=sha(a);r.hidden=sha(b);r.restored=sha(restored);
  Object.assign(r,await c.evaluate(`(${compare})(${JSON.stringify([a,b,restored])})`));
  if(!effect(r))r.reason='no pixel effect';
}

export function installFrameTrace(target){
  const ids=new WeakMap();let nextId=0,running=true;
  const frames=[],shots=[];
  const inspect=()=>{
    const candidates=[...document.querySelectorAll('[data-testid]')].filter(n=>n.dataset.testid===target);
    const nodes=candidates.slice(0,4).map(n=>{
      if(!ids.has(n))ids.set(n,++nextId);
      const r=n.getBoundingClientRect(), css=getComputedStyle(n);
      const parents=[];
      for(let a=n.parentElement;a&&parents.length<5;a=a.parentElement){const q=getComputedStyle(a);parents.push([q.opacity,q.transform,q.overflow])}
      const animations=[];
      for(let a=n;a;a=a.parentElement)for(const q of a.getAnimations())animations.push([q.animationName??q.transitionProperty??'animation',q.playState,Math.round(q.currentTime??0)]);
      return {id:ids.get(n),rect:[r.x,r.y,r.width,r.height],scroll:[scrollX,scrollY],opacity:css.opacity,transform:css.transform,
        visible:n.checkVisibility({visibilityProperty:true,opacityProperty:true}),parents,animations};
    });
    return {at:Math.round(performance.now()*10)/10,count:candidates.length,nodes};
  };
  const sample=()=>{if(!running)return;const state=inspect();const previous=frames.at(-1);if(frames.length<240&&(!previous||JSON.stringify(state.nodes)!==JSON.stringify(previous.nodes)||state.at-previous.at>100))frames.push(state);requestAnimationFrame(sample)};
  requestAnimationFrame(sample);
  window.__paintFrameTrace={shot:(label,clip)=>shots.push({label,clip,...inspect()}),finish:()=>{running=false;return {frames,shots}}};
}
