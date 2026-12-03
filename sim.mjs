export const defaults = {n:1000, seed:42, demand:5, ambulances:14, operators:3, dispatch:3, traffic:1.2, closures:0, distance:6, access:0, walk:1.2, carry:.55, obstruction:0, hospital:10, capacity:4, handover:12, severe:25, comm:1, equipment:90, referral:10, availability:45, zones:2, rescue:0, recognition:4};
export const scenarios = {
'Empty major road':{traffic:.8,access:0},'Peak urban traffic':{traffic:1.9},'Narrow gully':{access:300,obstruction:2},'Semi-urban colony':{distance:9,access:120},'Remote highway':{distance:25,hospital:32},'Highway near a city':{distance:12,hospital:14},'Multiple-vehicle collision':{severe:65,demand:10,rescue:9},'Rural emergency':{distance:15,hospital:24,demand:2},'Remote tribal emergency':{distance:20,hospital:36,access:600},'High-rise emergency':{access:100,obstruction:10},'Suspected heart attack':{recognition:22,severe:60,referral:25},'Suspected stroke':{recognition:45,severe:65,referral:30},'Cardiac arrest':{severe:100,recognition:1},'Obstetric emergency':{referral:30,severe:45},'Ambulance shortage':{ambulances:3},'Hospital capacity shortage':{capacity:1,handover:25},'Inaccessible patient':{access:900,obstruction:8},'Rescue assistance':{rescue:20,access:180},'Incorrect location':{comm:14},'Simultaneous emergencies':{demand:50},'Inter-hospital transfer':{recognition:0,referral:75,hospital:22},'City-wide surge':{demand:28},'Flood disruption':{closures:50,access:450,traffic:2},'Mass casualty':{demand:80,severe:80,rescue:14},'Communication failure':{comm:25,dispatch:8}
};
export const variants = {
'Existing baseline':{},'Improved location':{comm:.65},'Last-mile intelligence':{access:.8,obstruction:.75,extra:1},'Improved dispatch':{dispatch:.78},'Traffic-aware routing':{travel:.9},'Hospital capability matching':{referral:.7,detour:1.08},'Hospital prenotification':{handover:.83,extra:.6},'Coordinated referral':{referralTime:.75},'Combined EmergX':{comm:.65,access:.8,obstruction:.75,extra:1.6,dispatch:.78,travel:.9,referral:.7,detour:1.08,handover:.83,referralTime:.75}
};
export const intervals = ['Recognition','Operator queue','Processing','Fleet queue','Scene driving','Physical access','Scene care','Extraction','Hospital driving','Handover queue','Handover','Additional referral'];
class Calendar {
  items=[];
  push(event){
    let position=this.items.length;
    this.items.push(event);
    while(position){
      const parent=(position-1)>>1;
      if(this.items[parent].time<=event.time) break;
      this.items[position]=this.items[parent];
      position=parent;
    }
    this.items[position]=event;
  }
  pop(){
    const root=this.items[0], last=this.items.pop();
    if(!this.items.length) return root;
    let position=0;
    while(position*2+1<this.items.length){
      let child=position*2+1;
      if(this.items[child+1]?.time<this.items[child].time) child++;
      if(this.items[child].time>=last.time) break;
      this.items[position]=this.items[child];
      position=child;
    }
    this.items[position]=last;
    return root;
  }
}
export const lastMile = (access,walk,carry,obstruction) => ({
  contact: access/walk/60 + obstruction/2,
  extraction:access/carry/60 + obstruction/2
});
export function describe(values,total=values.length) {
  const a=values.filter(Number.isFinite).sort((x,y)=>x-y), n=a.length;
  if(!n) return {n:0,missing:total?100:null};
  const q=p=>{const k=(n-1)*p;return a[Math.floor(k)]+(a[Math.ceil(k)]-a[Math.floor(k)])*(k%1);};
  const mean=a.reduce((x,y)=>x+y,0)/n;
  return {n,missing:total?(total-n)*100/total:null,min:a[0],max:a[n-1],mean,sd:n>1?Math.sqrt(a.reduce((x,y)=>x+(y-mean)**2,0)/(n-1)):null,iqr:q(.75)-q(.25),p10:q(.1),p25:q(.25),p50:q(.5),p75:q(.75),p90:q(.9),p95:q(.95),p99:q(.99)};
}
export function simulate(config, intervention='Existing baseline'){
  const p={...defaults,...config}, v=variants[intervention];
  let seed=p.seed>>>0;
  const rand=()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return (seed+.5)/4294967296;};
  const calendar=new Calendar(), incidents=[], operators=[], fleet=[], hospital=[];
  const enqueue=(kind,time,job)=>calendar.push({kind,time,job});
  for(let i=0,time=0;i<p.n;i++){
    time+=-Math.log(1-rand())*60/p.demand;
    const noise=Array.from({length:12},rand);
    const job={id:i+1,time,noise,zone:Math.floor(noise[0]*p.zones),stages: Array(12).fill(null),severe:noise[1]<p.severe/100,state:'new'};
    incidents.push(job);
    enqueue('call',time+p.recognition*(.3+1.4*noise[2]),job);
  }
  const available=p.ambulances, opCount=p.operators, handoverSlots=p.capacity;
  let opBusy=0, fleetBusy=0, hospitalBusy=0, maximumFleetQueue=0, maximumOperatorQueue=0, maximumHospitalQueue=0, opMinutes=0, fleetMinutes=0, hospitalMinutes=0;
  let opHead=0, fleetHead=0, hospHead=0, waitingFleet=0;
  const idle=Array.from({length:available},(_,i)=>({zone:i%p.zones}));
  function fillOperators(t){
    while(opBusy<opCount && opHead<operators.length){
      const job=operators[opHead++];
      opBusy++;
      job.stages[1]=t-job.call;
      job.stages[2]=p.dispatch*(v.dispatch??1)*(.65+.7*job.noise[3])+p.comm*(v.comm??1)*(.35+1.3*job.noise[4])+(v.extra??0);
      opMinutes+=job.stages[2];
      enqueue('dispatch',t+job.stages[2],job);
    }
  }
  function fillFleet(t){
    while(idle.length && fleetHead<fleet.length){
      const job=fleet[fleetHead++];
      if(job.state!=='queued') continue;
      const choice=idle.findIndex(vehicle=>vehicle.zone===job.zone);
      job.vehicle=idle.splice(Math.max(0,choice),1)[0];
      job.state='assigned';
      waitingFleet--;
      fleetBusy++;
      job.assigned=t;
      job.stages[3]=t-job.ready;
      const traffic=p.traffic*(1+p.closures/100)*(v.travel??1);
      job.stages[4]=p.distance*2*(.55+.9*job.noise[5])*traffic*(job.zone===job.vehicle.zone?1:1.4);
      const access=lastMile(p.access*(v.access??1),p.walk,p.carry,p.obstruction*(v.obstruction??1));
      job.stages[5]=access.contact;
      job.stages[6]=4+8*job.noise[6]+(job.severe?5:0)+(job.noise[7]>p.equipment/100?4:0);
      job.stages[7]=access.extraction+p.rescue*(.5+job.noise[8]);
      job.stages[8]=p.hospital*1.7*(.55+.9*job.noise[9])*traffic*(job.severe?(v.detour??1):1);
      job.response=t+job.stages[4]-job.call;
      job.contact=job.response+job.stages[5];
      const arrival=t+job.stages.slice(4,9).reduce((a,b)=>a+b,0);
      job.hospital=arrival-job.call;
      enqueue('hospital',arrival,job);
    }
  }
  function fillHospital(t){
    while(hospitalBusy<handoverSlots && hospHead<hospital.length){
      const job=hospital[hospHead++];
      hospitalBusy++;
      job.stages[9]=t-job.arrived;
      job.stages[10]=p.handover*(v.handover??1)*(.6+.8*job.noise[10]);
      hospitalMinutes+=job.stages[10];
      enqueue('handover',t+job.stages[10],job);
    }
  }
  let end=0;
  while(calendar.items.length){
    const {kind,time,job}=calendar.pop();
    end=time;
    switch(kind){
      case 'call':
        job.call=time; job.stages[0]=time-job.time;
        operators.push(job);fillOperators(time);
        maximumOperatorQueue=Math.max(maximumOperatorQueue,operators.length-opHead);
        break;
      case 'dispatch':
        opBusy--; fillOperators(time);
        job.ready=time;job.state='queued';fleet.push(job);waitingFleet++;fillFleet(time);
        if(job.state==='queued') enqueue('deadline',time+p.availability,job);
        maximumFleetQueue=Math.max(maximumFleetQueue,waitingFleet);
        break;
      case 'deadline':
        if(job.state==='queued'){job.state='unserved';waitingFleet--;}
        break;
      case 'hospital':
        job.arrived=time; hospital.push(job);fillHospital(time);
        maximumHospitalQueue=Math.max(maximumHospitalQueue,hospital.length-hospHead);
        break;
      case 'handover': {
        hospitalBusy--;fillHospital(time);
        job.handover=time-job.call;
        job.referral=job.noise[11]<p.referral/100*(v.referral??1);
        job.stages[11]=job.referral?(20+p.hospital*2)*(v.referralTime??1):0;
        job.appropriate=job.referral?job.handover+job.stages[11]:job.hospital;
        enqueue('release',time+8+job.stages[11],job);
        break;
      }
      case 'release':
        fleetBusy--;fleetMinutes+=time-job.assigned;
        job.state='served';idle.push(job.vehicle);fillFleet(time);
        break;
    }
  }
  const names=['response','contact','hospital','handover','appropriate'];
  const metrics=Object.fromEntries(names.map(name=>[name,describe(incidents.map(j=>j[name]),p.n)]));
  const horizon=Math.max(end,1), served=incidents.filter(j=>j.state==='served').length;
  const utilization={operators:opMinutes/opCount/horizon,fleet:fleetMinutes/available/horizon,hospital:hospitalMinutes/handoverSlots/horizon};
  return {metrics,served,unserved:p.n-served,peaks:{operators:maximumOperatorQueue,fleet:maximumFleetQueue,hospital:maximumHospitalQueue},utilization,throughput:served*60/horizon,horizon,stageMeans:intervals.map((stage,i)=>({stage,...describe(incidents.filter(j=>j.state==='served').map(j=>j.stages[i]),p.n)})),incidents};
}
