import {roadProfiles,roadSurfaces,vehicleTypes} from './corridor.mjs';

const spriteColours=['#9ac0d2','#e2ddc9','#7f9db9','#d28567','#a5a579','#dbb465','#c5c9ca','#7783a9'];
const sceneBox={width:624,height:404,x:396,y:201};
const round=(ctx,x,y,w,h,r,colour)=>{
 ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.fillStyle=colour;ctx.fill();
};
function vehicleSprite(ctx,x,y,angle,kind,id,time){
 const size={car:[25,11],truck:[51,14],bike:[15,6],ambulance:[33,14]}[kind];
 const [w,h]=size;
 const index=Number(id)%spriteColours.length||0;
 const paint=kind==='ambulance'?'#f5f8f9':spriteColours[index];
 ctx.save();ctx.translate(x,y);ctx.rotate(angle);
 ctx.shadowColor='#0009';ctx.shadowBlur=6;ctx.shadowOffsetY=2;
 round(ctx,-w/2,-h/2,w,h,kind==='bike'?3:3.5,paint);
 ctx.shadowBlur=0;ctx.shadowOffsetY=0;
 if(kind==='bike'){
  round(ctx,-7,-1.6,14,3.2,1.5,'#222936');
  round(ctx,-4,-2.7,9,5.4,2,paint);
  round(ctx,-1.9,-2.5,5,5,2.5,'#dae2e9');
  round(ctx,6,-1,2,2,1,'#fff2ce');
 }else{
  for(const axle of [-w*.33,w*.31]){
   round(ctx,axle-2,-h/2-1.4,4,2.5,1,'#12171d');
   round(ctx,axle-2,h/2-1.1,4,2.5,1,'#12171d');
  }
  if(kind==='truck'){
   round(ctx,-w/2+1,-h/2+1,w*.65,h-2,1.8,'#9ba5a9');
   for(let j=-22;j<7;j+=4){ctx.fillStyle='#e5ebef70';ctx.fillRect(j,-4,.9,8);}
   round(ctx,13,-h/2+1,10,h-2,2,paint);
   round(ctx,17,-h/2+2,3,h-4,1,'#273b49');
  }else{
   round(ctx,-w*.34,-h*.39,w*.57,h*.78,2,'#e7eefa55');
   round(ctx,w*.19,-h*.43,4,h*.86,1,'#253743');
   round(ctx,-w*.39,-h*.38,3,h*.76,1,'#345264');
   if(kind==='ambulance'){
    ctx.fillStyle='#df5c63';ctx.fillRect(-w*.33,-h/2,16,2);ctx.fillRect(-w*.33,h/2-2,16,2);
    ctx.fillRect(-7,-3,2.5,6);ctx.fillRect(-9,-1,6.5,2);
    const flash=Math.floor(time*5)%2;
    ctx.shadowBlur=flash?10:0;ctx.shadowColor='#54aaff';
    round(ctx,2,-6,2.6,12,1,flash?'#64c5ff':'#2480e2');
    ctx.shadowBlur=0;
   }
  }
  ctx.fillStyle='#fbd9a9';ctx.fillRect(w/2-1.8,-h/2+1,2,2);ctx.fillRect(w/2-1.8,h/2-3,2,2);
  ctx.fillStyle='#d95b55';ctx.fillRect(-w/2,-h/2+1,1.6,2);ctx.fillRect(-w/2,h/2-3,1.6,2);
 }
 ctx.restore();
}
function tree(ctx,x,y,r){
 ctx.fillStyle='#0b1716';ctx.beginPath();ctx.ellipse(x+4,y+6,r,r*.82,0,0,Math.PI*2);ctx.fill();
 for(const [dx,dy,size,colour] of [[0,0,1,'#254844'],[-3,-2,.68,'#345e50'],[4,2,.52,'#3b6255']]){
  ctx.fillStyle=colour;ctx.beginPath();ctx.arc(x+dx,y+dy,r*size,0,Math.PI*2);ctx.fill();
 }
}
function building(ctx,x,y,w,h,shade){
 round(ctx,x+4,y+6,w,h,5,'#101f26');
 round(ctx,x,y,w,h,4,shade);
 round(ctx,x+3,y+3,w-6,h-6,3,'#364b53');
 ctx.fillStyle='#83909234';ctx.fillRect(x+6,y+7,w-12,4);
 for(let i=10;i<w-8;i+=13){round(ctx,x+i,y+15,8,6,1,'#718186');}
}
function signalLamp(ctx,x,y,light){
 round(ctx,x-7,y-16,14,32,4,'#111923');
 for(const [i,c] of ['red','amber','green'].entries()){
  const lit=light===c;
  ctx.shadowBlur=lit?8:0;ctx.shadowColor=['#ff6c65','#fbce68','#53eea8'][i];
  round(ctx,x-3,y-11+i*8,6,6,3,lit?ctx.shadowColor:'#435056');
 }
 ctx.shadowBlur=0;
}
function canvasBackground(ctx,p,layout,route){
 const {width,height,x,y}=sceneBox;
 const road=roadProfiles[p.road], {mainHalf,crossHalf}=layout;
 ctx.fillStyle=p.road==='rural'||p.road==='highway'?'#213c36':'#243c42';ctx.fillRect(0,0,width,height);
 ctx.fillStyle='#c4d8d90c';
 for(let i=0;i<width;i+=19)ctx.fillRect(i,0,.7,height);
 for(let i=0;i<height;i+=19)ctx.fillRect(0,i,width,.7);
 const rural=p.road==='rural'||p.road==='highway';
 const plots=rural?[[34,47],[90,75],[155,26],[255,62],[546,55],[578,95],[28,321],[120,347],[244,309],[534,321],[571,357]]:
 [[22,37],[130,42],[228,44],[508,48],[35,321],[150,323],[257,321],[508,324]];
 for(const [i,[px,py]] of plots.entries()){
  if(rural)tree(ctx,px,py,14+(i%4)*3);
  else building(ctx,px,py,i===3||i===7?79:54,37+(i%3)*7,i%2?'#566879':'#647176');
 }
 if(route==='Rendezvous + walk'){
  ctx.fillStyle='#3a444a';ctx.fillRect(0,y-38,width*.55,76);
  ctx.fillStyle='#c2d0c6';ctx.fillRect(0,y+37,width*.55,2);
  ctx.strokeStyle='#e9bd62';ctx.setLineDash([7,8]);ctx.lineWidth=2;
  ctx.beginPath();ctx.moveTo(230,y+50);ctx.lineTo(570,y+50);ctx.stroke();ctx.setLineDash([]);
  ctx.font='600 12px system-ui';ctx.fillStyle='#dcece9';ctx.fillText('RENDEZVOUS',152,y-56);ctx.fillText('PATIENT',532,y+80);
  return;
 }
 ctx.fillStyle='#71818a';
 ctx.fillRect(0,y-mainHalf-5,width,2*mainHalf+10);
 ctx.fillRect(x-crossHalf-5,0,crossHalf*2+10,height);
 ctx.fillStyle='#313a44';
 ctx.fillRect(0,y-mainHalf,width,2*mainHalf);
 ctx.fillRect(x-crossHalf,0,crossHalf*2,height);
 ctx.strokeStyle='#778087';ctx.lineWidth=1;ctx.setLineDash([8,8]);
 for(let k=1;k<road.lanes*2;k++){
  if(k===road.lanes)continue;
  const yy=y-mainHalf+k*mainHalf/road.lanes;
  ctx.beginPath();ctx.moveTo(0,yy);ctx.lineTo(x-crossHalf,yy);ctx.moveTo(x+crossHalf,yy);ctx.lineTo(width,yy);ctx.stroke();
 }
 ctx.strokeStyle='#ceb67c';ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(x-crossHalf,y);ctx.moveTo(x+crossHalf,y);ctx.lineTo(width,y);
 ctx.moveTo(x,0);ctx.lineTo(x,y-mainHalf);ctx.moveTo(x,y+mainHalf);ctx.lineTo(x,height);ctx.stroke();
 ctx.setLineDash([]);
 ctx.fillStyle='#dbe4e2a0';
 const cy=y-mainHalf, cx=x-crossHalf;
 for(let i=0;i<Math.floor(mainHalf*2/8);i++)ctx.fillRect(cx-9,cy+i*8+2,6,3);
 for(let i=0;i<Math.floor(crossHalf*2/8);i++)ctx.fillRect(cx+i*8+2,y+mainHalf+3,3,6);
 if(['wet','water'].includes(p.surface)){
  for(let i=0;i<11;i++){
   ctx.fillStyle=p.surface==='water'?'#89bed824':'#71a6cd16';
   ctx.beginPath();ctx.ellipse(24+i*52,y-18+(i%3)*14,18+(i%4)*3,3+i%4,-.08,0,Math.PI*2);ctx.fill();
  }
 }else if(p.surface==='rough'){
  ctx.strokeStyle='#1f2931';ctx.lineWidth=1.1;
  for(let i=1;i<12;i++){const a=i*48;ctx.beginPath();ctx.moveTo(a,y-16);ctx.lineTo(a+7,y-9);ctx.lineTo(a+4,y+1);ctx.stroke();}
 }
 if(road.parking>0||p.obstruction>0){
  for(let i=0;i<4;i++)vehicleSprite(ctx,38+i*42,y-mainHalf+7,0,i===2?'truck':'car',String(i+4),0);
 }
}
function junctionLayout(p){
 const {x,y}=sceneBox;
 const road=roadProfiles[p.road];
 const mainHalf=road.lanes*(road.width<3?15:17)+4,crossHalf=25;
 return {mainHalf,crossHalf,x,y,stopMain:x-crossHalf-13,stopCross:y+mainHalf+14};
}
function queuePositions(ids, side, layout, road, vehicles){
 const slots=side==='main'?road.lanes:1;
 const occupied=Array(slots).fill(0);
 const mapping=new Map();
 ids.forEach((id,index)=>{
  const lane=index%slots;
  const v=vehicles.get(id);
  const span=v?vehicleTypes[v.type].length*3.8+8:23;
  const distance=occupied[lane]+span*.5;
  occupied[lane]+=span;
  if(side==='main')mapping.set(id,{x:layout.stopMain-distance,y:layout.y-layout.mainHalf+(lane+.5)*layout.mainHalf/slots});
  else mapping.set(id,{x:layout.x+layout.crossHalf/2,y:layout.stopCross+distance});
 });
 return mapping;
}
export function createRoadScene(canvas,leg,run,p){
 const ctx=canvas.getContext('2d');
 if(!ctx)return ()=>{};
 const dpr=Math.min(2,globalThis.devicePixelRatio||1);
 canvas.width=sceneBox.width*dpr;canvas.height=sceneBox.height*dpr;ctx.scale(dpr,dpr);
 const {width,height}=sceneBox;
 const layout=junctionLayout(p);
 const background=document.createElement('canvas');background.width=width;background.height=height;
 canvasBackground(background.getContext('2d'),p,layout,run.route);
 const vehicleMap=new Map(leg?.arrivals.map(v=>[v.id,v])??[]);
 const releaseAt=new Map();
 for(const v of leg?.departures??[]){const k=Math.floor(v.sec/5);const list=releaseAt.get(k)??[];list.push(v);releaseAt.set(k,list);}
 const left=layout.x-layout.crossHalf-8, bottom=layout.y+layout.mainHalf+10;
 const frameAt=t=>leg.frames[Math.min(t,leg.frames.length-1)];
 const road=roadProfiles[p.road];
 let frameCache;
 return (clock,zoom=1)=>{
  ctx.clearRect(0,0,width,height);
  ctx.save();
  ctx.translate(350*(1-zoom),201*(1-zoom));
  ctx.scale(zoom,zoom);
  ctx.drawImage(background,0,0);
  const time=Math.max(0,clock), t=Math.floor(time);
  if(!leg){
   const parking=run.drive;
   vehicleSprite(ctx,Math.min(230,38+192*time/parking),layout.y-13,0,'ambulance','ambulance',time);
   if(time>=parking){
    const walk=Math.min(1,(time-parking)/run.walk);
    round(ctx,228+walk*342,layout.y+46,9,9,4,'#ffce78');
   }
   ctx.restore();
   return;
  }
  const f=frameAt(t);
  const next=frameAt(t+1);
  const ease=1-Math.pow(1-(time-t),2);
  if(!frameCache||frameCache.t!==t){
   const maps=side=>[queuePositions(f[side+'Ids'],side,layout,road,vehicleMap),queuePositions(next[side+'Ids'],side,layout,road,vehicleMap)];
   frameCache={t,main:maps('main'),cross:maps('cross')};
  }
  if(f.phase==='closed'){
   ctx.save();ctx.strokeStyle='#fbac67';ctx.setLineDash([8,6]);ctx.lineWidth=5;
   ctx.beginPath();ctx.moveTo(left,layout.y-layout.mainHalf);ctx.lineTo(left,layout.y+layout.mainHalf);ctx.stroke();ctx.restore();
  }
  if(!leg.unsignalized){
   signalLamp(ctx,left-12,layout.y-layout.mainHalf-22,f.phase==='main'?'green':'red');
   signalLamp(ctx,layout.x+layout.crossHalf+15,bottom+21,f.phase==='cross'?'green':'red');
  }
  for(const side of ['main','cross']){
   const [before,after]=frameCache[side],angle=side==='main'?0:-Math.PI/2;
   for(const [id,pos] of before){
    const v=vehicleMap.get(id), dest=after.get(id);
    const x=dest?pos.x+(dest.x-pos.x)*ease:pos.x;
    const y=dest?pos.y+(dest.y-pos.y)*ease:pos.y;
    if(v&&x>-60&&x<width+60&&y>-60&&y<height+60)vehicleSprite(ctx,x,y,angle,v.type,id,time);
   }
   for(const [id,pos] of after){
    const v=vehicleMap.get(id);
    if(before.has(id)||!v||v.sec!==t+1)continue;
    const x=pos.x-(side==='main'?(1-ease)*42:0);
    const y=pos.y+(side==='cross'?(1-ease)*42:0);
    vehicleSprite(ctx,x,y,angle,v.type,id,time);
   }
  }
  for(const k of [Math.floor(t/5)-1,Math.floor(t/5)]){
   for(const v of releaseAt.get(k)??[]){
    const elapsed=time-v.sec;
    if(elapsed<0||elapsed>5)continue;
    const advance=elapsed*17*road.speed/40*roadSurfaces[p.surface].speed;
    if(v.side==='main')vehicleSprite(ctx,left+advance,layout.y-layout.mainHalf+layout.mainHalf/road.lanes*.5,0,v.type,v.id,time);
    else vehicleSprite(ctx,layout.x+layout.crossHalf/2,bottom-advance,-Math.PI/2,v.type,v.id,time);
   }
  }
  if(time>=leg.ambulanceAt-16&&time<leg.ambulanceAt-1&&f.mainPosition<0){
   const y=layout.y-layout.mainHalf+layout.mainHalf/road.lanes*.5;
   const queued=[...frameCache.main[0].values()].filter(pos=>Math.abs(pos.y-y)<1);
   const tail=queued.at(-1)?.x??layout.stopMain;
   vehicleSprite(ctx,Math.max(-40,tail-21-(leg.ambulanceAt-time)*7),y,0,'ambulance','ambulance',time);
  }
  ctx.restore();
 };
}
