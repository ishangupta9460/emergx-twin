import {runCorridor} from './corridor.mjs';
export const blueprintSources = {
  ERSS: { title:'MHA · Emergency Response Support System', url:'https://www.mha.gov.in/emergency-response-support-system-erss', note:'Documents existing multi-channel intake and computer-aided dispatch.' },
  NAS: { title:'MoHFW · National Ambulance Services Guidelines, 2026', url:'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2279073&lang=1&reg=48', note:'Describes standards and an intended map of facilities, capacity and critical-care preparedness.' },
  PH: { title:'Punjab and Haryana ambulance study · Jan–Dec 2025', url:'https://pubmed.ncbi.nlm.nih.gov/42830954/', note:'626,372 hotline calls; 91% of timed responses reached pickup within 30 minutes and 67% reached a facility within 60 minutes, as reported. These figures do not calibrate the simulation.' },
  TRAFFIC: { title:'EmergX · Documented traffic cases', url:'#traffic', note:'Reported traffic incidents and delays; case counts are not incidence rates.' },
  REFERRAL: { title:'CAG · Tamil Nadu ambulance audit, §3.3.5.1', url:'https://cag.gov.in/uploads/download_audit_report/2022/Report-No.-5-of-2024-069d631d023d5f4.89539046.pdf#page=60', note:'Among about 6.49 lakh interfacility calls in 2021, around 5.52 lakh cited unavailable doctors, specialists or facilities.' }
};
export const blueprintStages=['Intake','Verification','Dispatch','Travel to scene','Patient access & care','Destination coordination','Transport','Handover'];
const template=[
 ['Reporting','Witness sees a crash',0,3,1,'Location-enabled reporting','Use 112 and describe landmarks.', 'ERSS'],
 ['Reporting','Patient cannot report',0,5,3,'Accept a witness report or authorized sensor alert','Route uncertain alerts to an operator.', 'ERSS'],
 ['Reporting','No smartphone',0,4,2,'Use existing 112 voice intake','Capture a verbal location; preserve the call path.', 'ERSS'],
 ['Reporting','Caller does not know location',0,6,2,'Combine map pin, landmarks and caller confirmation','Confirm an accessible landmark with the crew.', 'ERSS'],
 ['Reporting','GPS pin is inaccurate',1,5,2,'Show accuracy and ask for confirmation','Treat uncertain pins as a search area.', 'ERSS'],
 ['Reporting','Weak internet',0,6,3,'Use low-bandwidth updates and voice fallback','Continue through the existing emergency call.', 'ERSS'],
 ['Reporting','Caller cannot type',0,4,2,'Offer voice-assisted reporting','Operator records spoken details.', 'ERSS'],
 ['Reporting','Authorized CCTV alert',0,5,3,'Send the alert for human review','Use existing incident channels if analytics fail.', 'ERSS'],
 ['Incident fusion','Several reports of one crash',1,6,2,'Propose a shared incident for operator confirmation','Keep original reports and allow reversal.', 'ERSS'],
 ['Incident fusion','Suspicious or potentially fake report',1,5,3,'Flag for operator verification','Follow dispatch protocol when urgent information warrants it.', 'ERSS'],
 ['Incident fusion','Genuine caller has no verified identity',1,3,1,'Use the report content and location','Never exclude a caller solely on identity.', 'ERSS'],
 ['Incident fusion','Two incidents on the same road',1,5,3,'Keep reports separate until operator confirmation','Split incident IDs and preserve dispatch history.', 'ERSS'],
 ['Incident fusion','One incident with multiple patients',2,7,4,'Record separate patient and mission identifiers','Escalate for additional units through incident command.', 'ERSS'],
 ['Incident fusion','Reports were incorrectly merged',1,6,7,'Allow an operator to split and reconcile records','A correction can add work; protect both assignments.', 'ERSS'],
 ['Incident fusion','Critical report has little supporting evidence',1,1,1,'Allow immediate dispatch under approved protocols','Continue verification in parallel.', 'ERSS'],
 ['Ambulance selection','Nearest unit has the slower ETA',2,3,2,'Compare eligible units by travel ETA','Use current dispatch location and operator judgment.', 'PH','eta'],
 ['Ambulance selection','Closest unit is occupied',2,5,2,'Filter occupied units before assignment','Confirm status over the existing dispatch channel.', 'PH'],
 ['Ambulance selection','Patient requires advanced support',2,6,3,'Filter for matching crew and equipment','Clinical or dispatch authority retains the decision.', 'NAS','als'],
 ['Ambulance selection','Assigned ambulance breaks down',2,11,5,'Alert the dispatcher and reassign an eligible backup','Existing operator handles recovery if digital status fails.', 'NAS','breakdown'],
 ['Ambulance selection','Several emergencies arrive together',2,8,5,'Track shared demand and use authorized prioritization','Use dispatch oversight and request additional resources.', 'ERSS'],
 ['Ambulance selection','Driver misses or rejects assignment',2,7,3,'Escalate on missing acknowledgement','Follow up by voice and reassign.', 'ERSS'],
 ['Ambulance selection','No nearby vehicle',2,12,7,'Request mutual aid from an authorized area','Keep the call active and record the escalation.', 'NAS','no-unit'],
 ['LifeLane','Smart intersection and authorized mission',6,12,7,'Ask the traffic authority for advance priority','Controller retains control and confirms clearance.', 'TRAFFIC','priority'],
 ['LifeLane','Ordinary signal with traffic officer',6,11,8,'Share the verified route and ETA with traffic police','Manual coordination using existing procedures.', 'TRAFFIC','manual'],
 ['LifeLane','No signal or officer',6,9,9,'Use existing signals and optional partner alerts','Plan on ordinary traffic if drivers cannot receive alerts.', 'TRAFFIC','ordinary'],
 ['LifeLane','Road physically blocked',6,15,8,'Compare a lawful alternate route','Confirm closures with field staff; never override barriers.', 'TRAFFIC','blocked'],
 ['LifeLane','Conflicting ambulance requests',6,9,9,'Escalate conflict for safe sequencing','Keep ordinary signal operation until resolved.', 'TRAFFIC','conflict'],
 ['LifeLane','Ambulance changes route',6,12,8,'Cancel stale requests and refresh ETA','Continue on the verified route under ordinary control.', 'TRAFFIC','reroute'],
 ['LifeLane','Ambulance stops unexpectedly',6,10,10,'Suspend now-unnecessary requests','Dispatcher checks status and decides whether backup is needed.', 'TRAFFIC','stopped'],
 ['LifeLane','Vehicle cannot prove mission authority',6,8,8,'Reject the priority request','Emergency dispatch and ordinary traffic rules still apply.', 'TRAFFIC','unauthorized'],
 ['LifeLane','Ambulance passes intersection',6,7,7,'Close the request on confirmed passage','Authorized signal operation continues.', 'TRAFFIC','passed'],
 ['LifeLane','Traffic connection drops',6,10,10,'Suspend digital priority','Use existing manual traffic procedures.', 'TRAFFIC','offline'],
 ['LifeLane','Priority would displace congestion',6,10,9,'Limit the scope to the authorized route','Traffic authority declines a request if constraints fail.', 'TRAFFIC','limited'],
 ['LifeLane','Railway gate or hard obstruction',6,14,10,'Use a lawful alternative when feasible','Wait when no safe alternative exists; gate control remains independent.', 'TRAFFIC','blocked'],
 ['LifeLane','Narrow lane has no room to clear',4,10,7,'Set an accessible rendezvous point and request field help','Keep crew access and patient extraction clocks separate.', 'TRAFFIC'],
 ['LifeLane','Traffic feed is stale',6,10,10,'Show data age and ask for driver observations','Fall back to ordinary travel until the route is confirmed.', 'TRAFFIC','stale'],
 ['Hospital readiness','Nearest hospital has no capacity',5,9,3,'Confirm a capable alternative before committing','Use authorized communication and reassess if none is confirmed.', 'REFERRAL','capacity'],
 ['Hospital readiness','Required specialist not present',5,8,4,'Filter for capability and receiving readiness','Clinicians confirm suitability and manage escalation.', 'REFERRAL','specialist'],
 ['Hospital readiness','Capacity information is stale',5,8,5,'Mark stale data as unconfirmed','Call the hospital directly before marking it ready.', 'NAS','stale-bed'],
 ['Hospital readiness','Hospital does not respond',5,8,5,'Escalate by the existing contact list','A missing response remains unconfirmed.', 'NAS','no-ack'],
 ['Hospital readiness','Hospital confirms readiness',7,8,4,'Send confirmation to crew and dispatch','Track handover separately from acceptance.', 'NAS'],
 ['Hospital readiness','Patient status changes in transit',5,9,6,'Ask authorized clinicians to reassess destination','Retain the original destination in the decision history.', 'NAS'],
 ['Hospital readiness','Several ambulances approach one hospital',5,8,5,'Share expected arrivals and ask for confirmations','Escalate capacity conflict with dispatch and receiving staff.', 'NAS'],
 ['Hospital readiness','Hospital has no EmergX software',5,7,6,'Use authorized telephone communication','Record acknowledgement manually.', 'NAS'],
 ['Hospital readiness','Capacity changes en route',5,8,4,'Notify crew and request reassessment','Preserve prior and revised assignments.', 'NAS','capacity'],
 ['Resilience','Internet unavailable',0,5,5,'Use offline-friendly capture and voice fallback','Existing dispatch remains independent.', 'ERSS','offline'],
 ['Resilience','GPS unavailable',1,6,4,'Use last-known timestamp plus manual confirmation','Show clearly that the position is stale.', 'ERSS'],
 ['Resilience','Server outage',2,6,6,'Continue using existing dispatch procedures','Reconcile queued records after recovery.', 'ERSS','offline'],
 ['Resilience','AI support fails',1,3,3,'Review reports manually','Expose rules and keep operator control.', 'ERSS'],
 ['Resilience','Traffic integration fails',6,9,9,'Withdraw digital priority','Authorized local control remains independent.', 'TRAFFIC','offline'],
 ['Resilience','False emergency vehicle identity',6,8,8,'Deny unauthorized corridor requests','Log request and verify vehicle through established channels.', 'TRAFFIC','unauthorized'],
 ['Resilience','Patient data exposure',2,3,3,'Use restricted access and minimum necessary data','Keep identity out of shared routing and analytics.', 'NAS'],
 ['Resilience','Unauthorized corridor activation',6,8,8,'Require verified mission and authority approval','Use auditable manual escalation.', 'TRAFFIC','unauthorized'],
 ['Resilience','Old information appears live',5,8,5,'Show source and freshness timestamps','Ask for renewed confirmation.', 'NAS','stale-bed'],
 ['Resilience','Agencies receive conflicting instructions',2,8,5,'Name a mission owner and track acknowledgement','Escalate and reconcile instructions.', 'ERSS']
];
const workflowTemplates=[
 ['Road accident','Ambulance · police · traffic authority · hospital',2,6,3,'Confirm location and severity; allocate road response.', 'PH','eta'],
 ['Heart attack','Medical crew · suitable receiving facility',5,7,4,'Confirm receiving capability with clinical oversight.', 'NAS','specialist'],
 ['Fire','Fire brigade · police · medical crew',4,12,8,'Coordinate rescue perimeter and casualty pickup.', 'ERSS'],
 ['Building collapse','Rescue teams · ambulances · disaster response',4,16,12,'Use a safe staging point and coordinate extraction.', 'ERSS'],
 ['Flood','Rescue teams · evacuation · shelters',4,16,12,'Confirm a safe rendezvous and compatible transport.', 'ERSS','blocked'],
 ['Industrial accident','Specialized responders · receiving facility',4,15,11,'Route responders through incident command and approved precautions.', 'ERSS'],
 ['Mass casualty','Multiple units · incident command · receiving facilities',2,14,9,'Coordinate resource and destination allocation.', 'ERSS'],
 ['Organ transfer','Transplant team · traffic authority · receiving facility',6,10,6,'Use a scheduled corridor subject to approval.', 'TRAFFIC','priority']
];
export const blueprintCases=[
 ...template.map(([group,name,stage,before,after,solution,fallback,source,flag],i)=>({id:'EMX-'+String(i+1).padStart(2,'0'),group,name,stage,before,after,solution,fallback,source,flag})),
 ...workflowTemplates.map(([name,agencies,stage,before,after,solution,source,flag],i)=>({id:'EMX-W'+(i+1),group:'Emergency workflows',name,stage,before,after,solution,fallback:'Follow agency-specific protocols. This drill follows one medical journey.',source,flag,agencies}))
];

export const blueprintEntities = {
 Incident:'Parent emergency with workflow and visit reference.',
 IncidentReport:'One independently recorded report and its review state.',
 Patient:'Synthetic restricted record tied to one incident.',
 EmergencyVehicle:'Availability, capability, distance and scene ETA.',
 Responder:'Crew or dispatcher role assigned to a mission.',
 Mission:'Assignment, destination and outcome for one model run.',
 LocationUpdate:'Time and schematic position for the active unit.',
 Hospital:'Facility reference and travel estimate.',
 HospitalCapability:'Category of care in this demonstration.',
 CapacityUpdate:'Availability, confirmation and freshness.',
 EmergencyRoute:'Candidate route, selection and assumed travel duration.',
 TrafficIntersection:'Schematic junction; no real control endpoint.',
 PriorityRequest:'Conceptual request disposition and authorization.',
 Notification:'Receiver, dispatch time and acknowledgment time.',
 AuditLog:'Ordered model decisions and operational intervals.'
};
export const lifeLaneScenarioIds=['smart','officer','unsignalized','closure','conflict','route-change','stopped','unauthorized','passed','offline','spillback','rail','narrow','stale'];
export function lifeLaneForDrill(drill){
 return drill.group==='LifeLane'?lifeLaneScenarioIds[blueprintCases.filter(row=>row.group==='LifeLane').findIndex(row=>row.id===drill.id)]:null;
}
const baseMinutes=[2,2,3,6,5,3,8,6];
export function runBlueprint(scenario, { traffic=1, access=0, handover=0, manual=false } = {}){
 const sceneMultiplier=Math.max(.5,Math.min(2,traffic));
 const formInputs={traffic:sceneMultiplier,access:Math.max(0,access),handover:Math.max(0,handover),manual};
 const corridor=lifeLaneForDrill(scenario);
 const trafficRun=corridor?runCorridor(corridor,{demandMain:660*sceneMultiplier,demandCross:420*sceneMultiplier,manual}):null;
 const build=assisted=>{
  const flag=scenario.flag;
  const advanced=assisted&&!manual&&!['offline','unauthorized'].includes(flag);
  const scenarioMinutes=advanced?scenario.after:scenario.before;
  const mode=assisted?'EmergX':'Baseline';
  const vehicles=[
   {id:'A',distanceKm:1.2,etaMin:12,available:flag!=='breakdown',capability:'BLS'},
   {id:'B',distanceKm:2.5,etaMin:6,available:true,capability:'ALS'},
   {id:'C',distanceKm:.8,etaMin:4,available:false,capability:'ALS'},
   ...(flag==='no-unit'?[{id:'D',distanceKm:8,etaMin:18,available:true,capability:'ALS',serviceArea:'Partner'}]:[])
  ];
  if(flag==='no-unit')for(const v of vehicles.slice(0,3))v.available=false;
  const eligible=vehicles.filter(v=>v.available&&(flag!=='als'||v.capability==='ALS'));
  const compareUnit=flag==='eta';
  const unit=eligible.sort((a,b)=>compareUnit&&advanced?a.etaMin-b.etaMin:a.distanceKm-b.distanceKm)[0];
  const hospitals=[
   {id:'H-A',etaMin:5,capability:flag==='specialist'?'Limited':'Suitable',confirmed:!['capacity','stale-bed','no-ack'].includes(flag),availability:flag==='capacity'?'Unavailable':'Unknown'},
   {id:'H-B',etaMin:9,capability:'Suitable',confirmed:true,availability:'Available'},
   {id:'H-C',etaMin:7,capability:'Limited',confirmed:true,availability:'Available'},
   {id:'H-D',etaMin:15,capability:'Suitable',confirmed:true,availability:'Available'}
  ];
  const facilityDecision=['capacity','specialist','stale-bed','no-ack'].includes(flag);
  const facility=facilityDecision?hospitals[1]:hospitals[0];
  const durations=[...baseMinutes];
  durations[scenario.stage]=scenarioMinutes;
  if(compareUnit||flag==='no-unit'||flag==='als'||flag==='breakdown')durations[3]=unit.etaMin;
  if(facilityDecision)durations[6]=facility.etaMin;
  durations[3]*=sceneMultiplier;
  durations[4]+=formInputs.access;
  durations[6]*=sceneMultiplier;
  durations[7]+=formInputs.handover;
  const corridorRun=trafficRun&&(assisted?trafficRun.after:trafficRun.before);
  if(Number.isFinite(corridorRun?.finish))durations[scenario.stage]=corridorRun.finish/60+(scenario.stage===4?formInputs.access:0);
  const minute=value=>Math.round(value*100)/100;
  let elapsed=0;
  const events=durations.map((value,i)=>{
   const start=elapsed, duration=minute(value);
   elapsed=minute(start+duration);
   return {stage:blueprintStages[i],startMin:start,durationMin:duration,endMin:elapsed,changed:i===scenario.stage};
  });
  const eligiblePriority=advanced&&['priority','limited'].includes(flag);
  const priority=eligiblePriority?'Modelled approved window':flag==='unauthorized'?'Denied · identity':flag==='conflict'?'Held · authority resolves conflict':flag==='passed'?'Closed after passage':flag==='stopped'?'Suspended after stop':flag==='stale'?'Withheld · stale traffic':flag==='offline'||manual?'Manual fallback':flag==='reroute'?'Old request cancelled':'No digital request';
  const reports=flag==='unauthorized'||scenario.group!=='Incident fusion'?1:3;
  const route=corridorRun?.route??(flag==='blocked'&&advanced?'Alternate':'Primary');
  const prefix=scenario.id+'-'+(assisted?'X':'B');
  const entities={
   Incident:[{id:scenario.id,scenario:scenario.name,workflow:scenario.agencies??'Ambulance · dispatch · hospital'}],
   IncidentReport:Array.from({length:reports},(_,i)=>({id:'R'+(i+1),receivedMin:i,source:i===0?'Caller':'Bystander',description:reports>1?['Vehicle crash','Collision reported','Person needs assistance'][i]:'Synthetic emergency report',candidateIncident:advanced&&reports>1&&scenario.name!=='Two incidents on the same road'?scenario.id:null,review:advanced&&reports>1?'Operator review':'Manual intake'})),
   Patient:[{id:'P-01',incident:scenario.id,synthetic:true,requiredSupport:flag==='als'?'ALS':'Crew assessment'},...(scenario.name.includes('multiple patients')?[{id:'P-02',incident:scenario.id,synthetic:true,requiredSupport:'Separate assessment'}]:[])],
   EmergencyVehicle:vehicles,
   Responder:[{id:'DSP-1',role:'Dispatcher'},{id:'CREW-'+unit.id,role:'Ambulance crew',vehicle:unit.id}],
   Mission:[{id:prefix,incident:scenario.id,vehicle:unit.id,hospital:facility.id,mode,endMin:elapsed,status:'Handover modelled for tracked patient'}],
   LocationUpdate:[{vehicle:unit.id,timeMin:events[2].endMin,position:'Unit base'},{vehicle:unit.id,timeMin:events[3].endMin,position:'Scene'},{vehicle:unit.id,timeMin:events[6].endMin,position:facility.id}],
   Hospital:hospitals.map(({id,etaMin})=>({id,etaMin})),
   HospitalCapability:hospitals.map(({id,capability})=>({hospital:id,capability})),
   CapacityUpdate:hospitals.map(h=>({hospital:h.id,confirmed:h.confirmed,status:h.confirmed?'Available at update':h.availability,timeMin:0,freshness:h.confirmed?'Scenario input':'Unconfirmed'})),
   EmergencyRoute:corridorRun?[{id:corridorRun.route,selected:true,endpoint:corridorRun.endpoint,driveSec:corridorRun.drive,queueSec:corridorRun.wait,stopSec:corridorRun.stop,walkSec:corridorRun.walk,elapsedSec:corridorRun.finish}]:[{id:'Primary',selected:route==='Primary',constraints:flag==='blocked'?'Closure assumed':'Scenario road network',transportMin:route==='Primary'?events[6].durationMin:null},{id:'Alternate',selected:route==='Alternate',constraints:'Alternative assumed feasible',transportMin:route==='Alternate'?events[6].durationMin:null}],
   TrafficIntersection:corridorRun?corridorRun.legs.map(l=>({id:l.id,enteredSec:l.ambulanceAt,clearedSec:l.unitPassed,peakMain:l.max.main,peakCross:l.max.cross,releasedMain:l.discharged.main,releasedCross:l.discharged.cross})):[{id:'J-1',authority:'Traffic control (synthetic)',controlMode:eligiblePriority?'Conceptual authorized priority':'Ordinary / manual'}],
   PriorityRequest:corridorRun?corridorRun.events.filter(e=>/priority|request|connection/i.test(e.event)):[{id:'PR-1',junction:'J-1',mission:prefix,status:priority,authorized:eligiblePriority}],
   Notification:[{id:'N-1',receiver:unit.id,sentMin:events[2].startMin,acknowledgedMin:events[2].endMin},{id:'N-2',receiver:facility.id,sentMin:events[5].startMin,acknowledgedMin:events[5].endMin}],
   AuditLog:events.map((e,i)=>({id:'EV-'+(i+1),...e,owner:i<3?'Dispatch':i<7?'Crew / dispatch':'Receiving team'}))
  };
  return {mode,totalMin:elapsed,sceneArrivalMin:events[3].endMin,hospitalArrivalMin:events[6].endMin,events,entities,unit:unit.id,hospital:facility.id,priority,route,advanced};
 };
 const before=build(false),after=build(true);
 return {scenarioId:scenario.id,corridor,trafficParameters:trafficRun?.parameters,inputs:formInputs,before,after,savedMin:Math.round((before.totalMin-after.totalMin)*100)/100,provenance:'SYNTHETIC · exact for the selected inputs, no measured project impact'};
}
export function blueprintReadiness(values){
 const weights=[25,25,15,25,10];
 return Math.round(weights.reduce((sum,w,i)=>sum+w*values[i],0)/100);
}
