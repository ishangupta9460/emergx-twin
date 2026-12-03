// Second-resolution illustrative point queues. No interface to deployed controllers.
export const corridorCases = [
 ['smart','Smart signals','priority','An authorized priority window can drain the ambulance approach early.'],
 ['officer','Normal signal with traffic police','officer','A traffic officer coordinates an early release after receiving the request.'],
 ['unsignalized','No signals and no traffic police','yield','An unsignalized junction alternates service. Connected drivers may create room if a usable shoulder exists.'],
 ['closure','Completely blocked road','reroute','Compare waiting for a road closure to lift with taking an available detour.'],
 ['conflict','Two ambulances on conflicting approaches','sequence','Queue both requests and serve one conflicting direction at a time.'],
 ['route-change','Ambulance changes route','replan','Both ambulances divert at the same checkpoint; EmergX updates the request to the new route.'],
 ['stopped','Ambulance stops unexpectedly','suspend','Suspend requests during the stop; continue ordinary service then resume when moving.'],
 ['unauthorized','Vehicle is not authorized','deny','An invalid request receives no priority. The vehicle can travel with ordinary traffic.'],
 ['passed','Ambulance clears the intersection','restore','End priority after passage and clear the junction before resuming its schedule.'],
 ['offline','Connection drops','fallback','Revoke the remote request at connection loss and return to locally scheduled service.'],
 ['spillback','Clearance would delay cross traffic','cap','Withhold extra priority when the cross-street queue exceeds the scenario limit.'],
 ['rail','Railway gate is closed','gate','No discharge through a closed gate; a longer detour may be available.'],
 ['narrow','Narrow lane with no room to yield','rendezvous','Compare driving through the lane with a rendezvous and a crew walk to the patient.'],
 ['stale','Traffic information is stale','deny','Keep ordinary traffic service while route information is unconfirmed.']
].map(([id,name,policy,description])=>({id,name,policy,description}));

const corridorPlans = {
 smart:{offset:38}, officer:{offset:48},
 unsignalized:{offset:11,unsignalized:true},
 closure:{offset:40,closureUntil:240},
 conflict:{offset:32,secondUnit:true},
 'route-change':{offset:40,changeRoute:true},
 stopped:{offset:32,stopUntil:110},
 unauthorized:{offset:43},passed:{offset:42},
 offline:{offset:37,lossAt:33},
 spillback:{offset:41,initialCross:29},
 rail:{offset:45,closureUntil:220},
 narrow:{offset:34,unsignalized:true,initialMain:15},
 stale:{offset:39}
};
export const corridorDefaults={ demandMain:660,demandCross:420,greenMain:30,greenCross:25,clearance:4,serviceGap:2,lead:22,minPhase:12,crossLimit:14,yieldShare:50,detourAvailable:true };
export const roadProfiles={
 arterial:{label:'Urban arterial',lanes:1,width:3.3,shoulder:1.2,speed:40,headway:1,parking:0},
 avenue:{label:'Divided city avenue',lanes:2,width:3.4,shoulder:1.2,speed:50,headway:.62,parking:0},
 highway:{label:'Highway approach',lanes:3,width:3.65,shoulder:2.6,speed:75,headway:.52,parking:0},
 market:{label:'Market street with kerbside parking',lanes:1,width:2.85,shoulder:.15,speed:22,headway:1.25,parking:.24},
 rural:{label:'Undivided rural road',lanes:1,width:3,shoulder:.65,speed:48,headway:1.1,parking:0},
 gully:{label:'Narrow residential gully',lanes:1,width:2.65,shoulder:0,speed:14,headway:1.5,parking:.18}
};
export const roadSurfaces={
 dry:{label:'Dry pavement',speed:1,headway:1},
 wet:{label:'Wet pavement',speed:.76,headway:1.22},
 rough:{label:'Broken pavement',speed:.66,headway:1.38},
 water:{label:'Waterlogged road',speed:.48,headway:1.65}
};
export const vehicleTypes={
 car:{length:4.5,headway:1},truck:{length:12,headway:1.55},bike:{length:2.1,headway:.7},
 ambulance:{length:5.6,headway:1.06}
};
const exact=(n,min,max,fallback)=>Number.isFinite(n)?Math.min(max,Math.max(min,n)):fallback;
const emergency=id=>id==='ambulance'||id==='second';
function trafficRandom(seed){
 let state=seed>>>0;
 return ()=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return state/4294967296;};
}
const directions=['main','cross'];
const clamp=(value,min,max,fallback)=>Number.isFinite(value)?Math.round(Math.max(min,Math.min(max,value))):fallback;

function junction(config, events){
 const q={main:[],cross:[]}, phaseLog=[], frames=[];
 const {junctionId:id,ambulanceAt,plan,parameters:p,policy,assisted}=config;
 const add=(sec,event,detail='')=>events.push({sec,junction:id,event,detail});
 const randomBySide={main:trafficRandom(p.seed+(plan.downstream?919:127)),cross:trafficRandom(p.seed+(plan.downstream?1151:387))};
 const arrivals=[],departures=[],yieldEvents=[];
 const observed={main:0,cross:0}, exposure={main:0,cross:0};
 const road=roadProfiles[p.road];
 const gapFactor=road.headway*roadSurfaces[p.surface].headway/(1-Math.max(road.parking,p.obstruction/100));
 const bikeShare=p.bikeShare/100, truckShare=p.truckShare/100*(1-bikeShare);
 let sequence=0, peakMetres={main:0,cross:0};
 const register=(side,t,type)=>{
   const vehicle={id:type?type:String(++sequence),type:type?'ambulance':'',side,sec:t};
   if(!type){const roll=randomBySide[side]();vehicle.type=roll<bikeShare?'bike':roll<bikeShare+truckShare?'truck':'car';}
   if(p.captureTraffic)arrivals.push(vehicle);
   return vehicle;
 };
 let phase='cross', changed=0, readyAt=0;
 let mainAhead=0, crossAhead=0, unitPassed=null, secondPassed=null, nextYield=0;
 let auth=false, seenLoss=false, restored=false, pressureBlocked=false, cancelled=false;
 let mainCredit=0,crossCredit=0, clears=0, totals={main:0,cross:0},entered={main:0,cross:0},max={main:0,cross:0};
 let cumulativeWait={main:0,cross:0};
 const initial={main:plan.initialMain??9,cross:plan.initialCross??7};
 for(const side of directions)for(let i=0;i<initial[side];i++)q[side].push(register(side,0));
 const signal=(sec)=>{
   const clock=(sec+plan.offset)%(p.greenMain+p.greenCross+2*p.clearance);
   if(clock<p.greenMain)return 'main';
   if(clock<p.greenMain+p.clearance)return 'all-red';
   if(clock<p.greenMain+p.clearance+p.greenCross)return 'cross';
   return 'all-red';
 };
 if(plan.closureUntil)add(0,'Passage closed','No vehicles may discharge before reopening');
 if(plan.changeRoute&&assisted)add(20,'Old route request cancelled','New request applies to the detour only');
 phaseLog.push({sec:0,phase});
 if(plan.stopUntil){
   add(24,assisted?'Request suspended':'Ambulance stopped','Scheduled stop lasts until '+plan.stopUntil+' s');
   add(plan.stopUntil,'Ambulance resumes','Main-road queue entry resumes');
 }
 if(assisted&&policy==='deny')add(0,'Priority withheld','Invalid authorization or stale feed; ordinary service continues');
 const secondAt=ambulanceAt+3;
 for(let t=0;t<=720;t++){
   if(plan.closureUntil&&t===plan.closureUntil)add(t,'Passage reopened','Queued vehicles may proceed on the scheduled approach');
   const wave=p.platooning?1+(p.platooning/100)*Math.sin((t+30)*Math.PI/40):1;
   for(const side of directions){
     const approachDemand=side==='main'?p.demandMain:p.demandCross;
     let credit=(side==='main'?mainCredit:crossCredit)+approachDemand*wave/3600;
     while(credit>=1){q[side].push(register(side,t));entered[side]++;credit--;}
     if(side==='main')mainCredit=credit;else crossCredit=credit;
   }
   if(t===ambulanceAt){mainAhead=q.main.length;q.main.push(register('main',t,'ambulance'));add(t,'Ambulance joins main queue',mainAhead+' vehicles ahead');}
   if(plan.secondUnit&&t===secondAt){crossAhead=q.cross.length;q.cross.push(register('cross',t,'second'));add(t,'Conflicting ambulance joins cross queue',crossAhead+' vehicles ahead');}
   if(assisted&&plan.lossAt===t){seenLoss=true;auth=false;add(t,'Connection lost','Remote request withdrawn; local cycle resumes safely');}
   const requests=['priority','officer','sequence','restore','suspend','cap','fallback','replan'].includes(policy);
   const eligible=assisted&&requests&&!seenLoss&&!plan.closureUntil&&t>=(plan.stopUntil??0)&&t>=ambulanceAt-(policy==='officer'?6:p.lead)&&unitPassed===null;
   if(eligible&&policy==='cap'&&q.cross.length>=p.crossLimit){
     if(!pressureBlocked){add(t,auth?'Priority withdrawn':'Priority held back',q.cross.length+' cross-street vehicles at queue guard');pressureBlocked=true;}
     cancelled=true;auth=false;
   }
   if(eligible&&!auth&&!cancelled){auth=true;add(t,policy==='officer'?'Officer request acknowledged':'Priority request accepted','Current minimum phase and clearance still apply');}
   // No priority in this toy network grants passage through a closed rail gate.
   let wanted=auth&&unitPassed===null?'main':signal(t);
   if(plan.unsignalized)wanted=(Math.floor(t/8)%2===0?'main':'cross');
   if(auth&&plan.secondUnit&&unitPassed!==null&&secondPassed===null)wanted='cross';
   if(!plan.unsignalized){
     if(phase==='all-red'){
       if(t-changed>=p.clearance&&wanted!=='all-red'){phase=wanted;changed=t;phaseLog.push({sec:t,phase});}
     }else if(wanted!==phase&&t-changed>=p.minPhase){
       phase='all-red';changed=t;phaseLog.push({sec:t,phase});
     }
   }else if(wanted!==phase){phase=wanted;changed=t;phaseLog.push({sec:t,phase});}
   const closed=t<(plan.closureUntil??0);
   const index=q.main.findIndex(v=>v.id==='ambulance');
   const canYield=assisted&&policy==='yield'&&!closed&&phase==='main'&&index>0&&road.shoulder>0&&q.main.length<=14&&t>=nextYield;
   if(canYield&&p.yieldShare>0&&t%Math.ceil(100/p.yieldShare)===0){
     // A consenting vehicle yields its place to the ambulance without leaving the queue.
     [q.main[index-1],q.main[index]]=[q.main[index],q.main[index-1]];
     if(p.captureTraffic)yieldEvents.push({sec:t,side:'main',vehicle:q.main[index].id});
     nextYield=t+2;clears++;
     if(clears===1)add(t,'First driver yields space','Vehicle remains queued behind the ambulance');
   }
   if(!closed&&phase!=='all-red'&&t>=readyAt&&q[phase].length){
     const vehicle=q[phase].shift();
     readyAt=t+Math.max(1,Math.round(p.serviceGap*gapFactor*vehicleTypes[vehicle.type].headway));
     if(p.captureTraffic)departures.push({sec:t,id:vehicle.id,side:phase,type:vehicle.type,queueSec:t-vehicle.sec});
     if(vehicle.id==='ambulance'){
       unitPassed=t;add(t,'Main ambulance clears',t-ambulanceAt+' s from queue entry');
       if(auth){
        add(t,plan.secondUnit&&secondPassed===null?'Main priority complete; cross request queued':'Priority completed','Local cycle after required clearance');
        restored=true;
        if(!plan.secondUnit||secondPassed!==null)auth=false;
       }
     } else if(vehicle.id==='second'){
       secondPassed=t;auth=false;add(t,'Cross-street ambulance clears',t-secondAt+' s from queue entry');
     } else totals[phase]++;
   }
   for(const side of directions){
     let count=0, metres=0;
     for(const v of q[side]){
       if(!emergency(v.id))count++;
       metres+=vehicleTypes[v.type].length+1.5;
     }
     peakMetres[side]=Math.max(peakMetres[side],Math.round(metres/(side==='main'?road.lanes:1)));
     if(t<300){observed[side]=totals[side];exposure[side]+=count;}
     max[side]=Math.max(max[side],count);
     cumulativeWait[side]+=count;
   }
   frames.push({sec:t,phase:closed?'closed':phase,main:q.main.length,cross:q.cross.length,mainReleased:totals.main,crossReleased:totals.cross,mainPosition:q.main.findIndex(v=>v.id==='ambulance'),crossPosition:q.cross.findIndex(v=>v.id==='second'),passed:unitPassed!==null,...(p.captureTraffic?{mainIds:q.main.slice(0,60).map(v=>v.id),crossIds:q.cross.slice(0,60).map(v=>v.id)}:{})});
   // Sample side effects to a fixed horizon, extended only if passage has not occurred.
   if(t>=300&&unitPassed!==null&&(!plan.secondUnit||secondPassed!==null))break;
 }
 return {id,frames,unsignalized:!!plan.unsignalized,peakMetres,release300:observed,exposure, ...(p.captureTraffic?{arrivals,departures,yieldEvents}:{}),phaseLog,ambulanceAt,unitPassed,secondAt:plan.secondUnit?secondAt:null,secondPassed,wait:unitPassed===null?null:unitPassed-ambulanceAt,mainAhead,crossAhead,clears,restored,initial,entered,discharged:totals,max,cumulativeWait,end:{main:q.main.filter(v=>!emergency(v.id)).length,cross:q.cross.filter(v=>!emergency(v.id)).length}};
}
export function runCorridor(caseId, overrides={}){
 const scenario=corridorCases.find(c=>c.id===caseId);
 if(!scenario)throw new RangeError('Unknown corridor scenario');
 const defaults=corridorDefaults;
 const settings=corridorPlans[caseId];
 const road=Object.hasOwn(roadProfiles,overrides.road)?overrides.road:caseId==='narrow'?'gully':'arterial';
 const surface=Object.hasOwn(roadSurfaces,overrides.surface)?overrides.surface:'dry';
 const travelFactor=40/roadProfiles[road].speed/roadSurfaces[surface].speed;
 const p={demandMain:clamp(overrides.demandMain,0,5400,defaults.demandMain),demandCross:clamp(overrides.demandCross,0,4200,defaults.demandCross),
   greenMain:clamp(overrides.greenMain,5,180,defaults.greenMain),greenCross:clamp(overrides.greenCross,5,180,defaults.greenCross),
   clearance:clamp(overrides.clearance,3,12,defaults.clearance),serviceGap:clamp(overrides.serviceGap,1,6,defaults.serviceGap),
   lead:clamp(overrides.lead,0,50,defaults.lead),minPhase:clamp(overrides.minPhase,5,40,12),crossLimit:clamp(overrides.crossLimit,6,30,defaults.crossLimit),
   yieldShare:clamp(overrides.yieldShare,0,100,defaults.yieldShare),detourAvailable:overrides.detourAvailable??true,manual:overrides.manual??false,road,surface,
   bikeShare:clamp(overrides.bikeShare,0,100,35),truckShare:clamp(overrides.truckShare,0,100,18),
   obstruction:clamp(overrides.obstruction,0,70,0),seed:clamp(overrides.seed,1,2147483647,112),
   platooning:clamp(overrides.platooning,0,90,0),closureSeconds:clamp(overrides.closureSeconds,15,600,settings.closureUntil??240),
   detourSecs:clamp(overrides.detourSecs,0,240,28),walkMetres:clamp(overrides.walkMetres,5,600,120),
   walkingSpeed:exact(overrides.walkingSpeed,.3,2,1.2),captureTraffic:overrides.captureTraffic===true};
 const run=assisted=>{
   const events=[];
   const intervention=assisted&&!p.manual;
   const detour=(intervention&&p.detourAvailable&&['reroute','gate'].includes(scenario.policy))||settings.changeRoute;
   const rendezvous=intervention&&caseId==='narrow';
   const approach=Math.round((detour?52+p.detourSecs:caseId==='offline'?65:52)*travelFactor);
   const stop=settings.stopUntil?settings.stopUntil-24:0;
   const entry=approach+stop;
   const interlink=Math.round((detour?38:25)*travelFactor);
   const exit=Math.round(25*travelFactor);
   const closedUntil=settings.closureUntil?p.closureSeconds:0;
   if(detour)events.push({sec:20,junction:'Route',event:'Use detour',detail:'Longer approach to avoid blocked or changed route'});
   const legs=[];
   if(rendezvous){
     const accessDrive=Math.round(70/roadSurfaces[surface].speed), walk=Math.round(p.walkMetres/p.walkingSpeed), finish=accessDrive+walk;
     events.push({sec:accessDrive,junction:'Access point',event:'Vehicle parks at accessible point',detail:'Crew walks '+p.walkMetres+' m at assumed '+p.walkingSpeed+' m/s'});
     events.push({sec:finish,junction:'Patient',event:'Crew reaches patient',detail:walk+' s modeled walk after parking'});
     return {mode:'EmergX',route:'Rendezvous + walk',events,legs,finish,endpoint:'Crew reaches patient',drive:accessDrive,wait:0,walk,stop:0,crossWait300:null,mainWait300:null};
   }
   const plan={...settings,closureUntil:closedUntil,stopUntil:settings.stopUntil?110:undefined,...(detour?{closureUntil:0,initialMain:4,offset:15}:{} )};
   const first=junction({junctionId:detour?'Junction A (detour)':'Junction A',ambulanceAt:entry,plan,parameters:p,policy:scenario.policy,assisted:intervention},events);
   legs.push(first);
   if(first.unitPassed!==null&&!rendezvous&&caseId!=='narrow'){
     legs.push(junction({junctionId:'Junction B',ambulanceAt:first.unitPassed+interlink,plan:{initialMain:5,offset:21,downstream:true},parameters:p,policy:'ordinary',assisted},events));
   }
   const last=legs.at(-1);
   const walk=caseId==='narrow'?45:0;
   const finish=last.unitPassed===null?null:last.unitPassed+exit+walk;
   if(finish!==null)events.push({sec:finish,junction:caseId==='narrow'?'Patient':'Hospital approach',event:'Endpoint reached',detail:caseId==='narrow'?'Crew reaches patient':'Modeled corridor exit reached'});
   events.sort((a,b)=>a.sec-b.sec);
   return {mode:assisted?'EmergX':'Conventional',route:detour?'Detour':caseId==='narrow'?'Narrow approach':'Primary',events,legs,finish,
     endpoint:caseId==='narrow'?'Crew reaches patient':'Hospital approach',
     drive:approach+(legs.length===2?interlink:0)+exit,
     wait:legs.some(x=>x.wait===null)?null:legs.reduce((a,x)=>a+x.wait,0),walk,stop,
     crossWait300:legs.reduce((a,x)=>a+x.exposure.cross,0),mainWait300:legs.reduce((a,x)=>a+x.exposure.main,0)};
 };
 const before=run(false),after=run(true);
 return {scenario,parameters:p,before,after,saved:before.finish===null||after.finish===null?null:before.finish-after.finish};
}


// Paired sensitivity to the class mix. Demand, signals and seed are held equal within each pair.
export function corridorSeedStudy(caseId,parameters,runs=16){
 const count=clamp(runs,1,64,16);
 const base=clamp(parameters.seed,1,2147483647,112);
 const pairs=Array.from({length:count},(_,i)=>{
   const seed=(base-1+i)%2147483647+1;
   const result=runCorridor(caseId,{...parameters,seed,captureTraffic:false});
   return {seed,before:result.before.finish,after:result.after.finish,saved:result.saved};
 });
 const saved=pairs.flatMap(p=>p.saved===null?[]:[p.saved]).sort((a,b)=>a-b);
 const percentile=q=>{
   if(!saved.length)return null;
   const i=(saved.length-1)*q,f=Math.floor(i);
   return Math.round((saved[f]+(saved[Math.ceil(i)]-saved[f])*(i-f))*10)/10;
 };
 return {pairs,completed:saved.length,improved:saved.filter(x=>x>0).length,tied:saved.filter(x=>x===0).length,
   slower:saved.filter(x=>x<0).length,p10:percentile(.1),median:percentile(.5),p90:percentile(.9)};
}
