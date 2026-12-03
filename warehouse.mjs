import {stateFleet} from './state-fleet.mjs';
import {systemPerformance,systemProblems,regionalSystemEvidence} from './system-research.mjs';
import {researchedTrafficIncidents} from './traffic-incidents.mjs';
import {sources,evidence,cases,auditCaseUrl} from './evidence.mjs';
import {recentCases} from './recent.mjs';
import {researchResults} from './research-results.mjs';

export const trafficRecords=[
 ...researchedTrafficIncidents,
 {id:'TRAFFIC-JAIPUR',type:'Ambulance blocked by a stopped car',region:'Rajasthan',city:'Jaipur',setting:'Urban',year:2026,category:'Transport',issue:'Road obstruction',traffic:'Reported obstruction',kind:'Media incident report',title:'NDTV · Jaipur road blockage',url:'https://www.ndtv.com/india-news/video-jaipur-woman-blocks-road-to-film-argument-ambulance-carrying-patient-stuck-behind-her-12029340/amp/1',period:'Reported 10 Sep 2026',note:'Video shows an ambulance behind an obstruction. Exact delay, arrival and patient outcome are unavailable.'},
 {id:'TRAFFIC-THANE',outcome:'Death reported',waitQualifier:'More than',type:'Paediatric road transfer caught in a highway jam',region:'Maharashtra',district:'Thane',setting:'Highway',year:2025,category:'Trauma',issue:'Traffic jam',traffic:'Reported congestion',kind:'Media incident report',title:'NDTV · Mumbai–Ahmedabad highway',url:'https://www.ndtv.com/india-news/baby-dies-after-ambulance-stuck-5-hours-in-mumbai-ahmedabad-highway-jam-9307148',period:'Sep 2025',reportedMinutes:300,note:'Report describes a wait of more than five hours during a transfer after a fall. No dispatch log or independent causal attribution is available.'},
 {id:'TRAFFIC-DELHI',outcome:'Death reported',type:'Family reports ambulance caught in a jam',region:'Delhi',city:'New Delhi',setting:'Urban',year:2025,category:'Medical',issue:'Traffic jam',traffic:'Reported congestion',kind:'Media incident report',title:'Times of India · Chandar Vihar',url:'https://timesofindia.indiatimes.com/city/delhi/ambulance-stuck-in-jam-woman-dies/articleshow/122888383.cms',period:'Jul 2025',note:'Family account describes congestion during transport. Wait duration and causal contribution were not independently verified.'},
 {id:'TRAFFIC-BLR',type:'Ambulance could not pass through an underpass',region:'Karnataka',city:'Bengaluru',setting:'Urban',year:2025,category:'Trauma',issue:'Vehicle clearance',traffic:'Reported obstruction',kind:'Media incident report',title:'New Indian Express · Bengaluru underpass',url:'https://www.newindianexpress.com/amp/story/cities/bengaluru/2025/Nov/28/techie-dies-as-ambulance-gets-stuck-in-underpass-in-bengaluru',period:'Nov 2025',note:'The patient was reportedly moved by car to the ambulance. This is a clearance barrier. No measured delay was published.'},
 {id:'TRAFFIC-AHD',type:'Ambulance congestion hotspots reported',region:'Gujarat',city:'Ahmedabad',setting:'Urban',year:2026,category:'Transport',issue:'Roadworks and diversions',traffic:'Reported congestion',kind:'Media summary',title:'Gujarat Samachar · Ahmedabad hotspots',url:'https://english.gujaratsamachar.com/news/gujarat/racing-against-time-stuck-in-traffic-ambulances-delayed-by-up-to-5-mins-at-23-ahmedabad-hotspots-38385347262',period:'May 2026',value:23,unit:'hotspots',note:'The report describes delays of up to five minutes. No individual records or sampling denominator are published.'},
 {id:'TRAFFIC-MODEL-DELHI',type:'Peak-hour ambulance coverage',region:'Delhi',setting:'Urban',year:2023,category:'Transport',issue:'Peak-hour travel',traffic:'Modelled traffic',kind:'Published model',title:'Capturing delays in response of emergency services in Delhi',url:'https://www.sciencedirect.com/science/article/pii/S0038012123000435',period:'Published 2023; observation window unverified',value:8,unit:'% coverage drop',note:'The study reports an 8% modelled peak-hour drop in coverage. This is a model output and does not quantify stopped-ambulance minutes.'}
];

const caseTags={
 'TN-AUDIT-01':['Trauma','Clock quality','Urban'],
 'TN-AUDIT-02':['Medical','Clock quality','Unknown'],
 'KL-RAIL-25':['Trauma','Location search','Unknown'],
 'TN-RAIL-25':['Trauma','Foot access','Unknown'],
 'UP-RAIL-25':['Trauma','Patient extraction','Unknown'],
 'UP-REFERRAL-25':['Medical','Referral coordination','Unknown']
};
function categoryFor(text){
 if(/stroke|myocard|diabet|infarction|stemi/i.test(text))return 'Medical';
 if(/pregnan|obstetr|neonat|maternal/i.test(text))return 'Maternal / neonatal';
 if(/trauma|burn|crash/i.test(text))return 'Trauma';
 return 'General EMS';
}
function settingFor(cohort){
 return /^(Urban|Rural|Tribal|Desert)$/i.test(cohort)?cohort:'Unknown';
}
const caseStages={
 'TN-AUDIT-01':'Records & review','TN-AUDIT-02':'Records & review',
 'KL-RAIL-25':'Access & pickup','TN-RAIL-25':'Access & pickup','UP-RAIL-25':'Access & pickup',
 'UP-REFERRAL-25':'Referral & acceptance'
};
const travelToScene=new Set(['TRAFFIC-WADACHIWADI','TRAFFIC-BLR']);
const knownPatientLeg=new Set([
 'TRAFFIC-THANE','TRAFFIC-DELHI','TRAFFIC-JAIPUR','TRAFFIC-KANPUR-CARDIAC','TRAFFIC-KHAMMAM','TRAFFIC-ATTAPPADY',
 'TRAFFIC-PITAMPURA','TRAFFIC-KANPUR-CONSTABLE','TRAFFIC-MAROL','TRAFFIC-NIMHANS-TRANSFER','TRAFFIC-HYDERABAD-IPL',
 'TRAFFIC-FATEHPUR-HEART','TRAFFIC-MAINPURI-GATE','TRAFFIC-JAIPUR-ADARSH-MALVIYA','TRAFFIC-HARIDWAR-SARAI',
 'TRAFFIC-BIDHNU','TRAFFIC-PALGHAR-NH48','TRAFFIC-SAMASTIPUR-CARRY','TRAFFIC-ETAWAH-HIGHWAY','TRAFFIC-GONDA-GATE',
 'TRAFFIC-PALWAL-MAIN','TRAFFIC-DANKAUR-MARKET','TRAFFIC-AMROHA-SAMBHAL','TRAFFIC-KHAGA-MARKET'
]);
function journeyStageFor(row){
 if(row.journeyStage)return row.journeyStage;
 if(caseStages[row.id])return caseStages[row.id];
 if(travelToScene.has(row.id))return 'Travel to scene';
 if(knownPatientLeg.has(row.id)||row.outcome==='Delivery during journey')return 'Transport to facility';
 if(row.traffic!=='Unknown')return 'Road travel · leg unconfirmed';
 const stage=row.stage??'';
 if(/assignment|preparation/i.test(stage))return 'Dispatch & assignment';
 if(/scene.*hospital|call.*drop|call.*hospital|arriv.*hospital/i.test(stage))return 'Transport to facility';
 if(/base to scene|call to.*scene|response time/i.test(stage))return 'Travel to scene';
 if(/handover/i.test(stage))return 'Handover & follow-up';
 if(/referral/i.test(stage))return 'Referral & acceptance';
 if(/inbound|call volume/i.test(stage))return 'Call & intake';
 return 'Stage not recorded';
}
function reasonFor(row){
 if(row.reason)return row.reason;
 const issue=row.issue??'Unknown';
 if(issue==='Unknown')return 'No problem classified';
 if(/clock/i.test(issue))return 'Records / verification';
 if(/foot|extraction|clearance/i.test(issue))return 'Physical access';
 if(/location/i.test(issue))return 'Location / tracking';
 if(/referral/i.test(issue))return 'Referral coordination';
 if(/works|closure|diversion|crossing/i.test(issue)&&!/junction/i.test(issue))return 'Road layout / works';
 if(/festival|tourist|event|procession/i.test(issue))return 'Event / seasonal congestion';
 if(/snow|rain/i.test(issue))return 'Weather-related congestion';
 if(/parking|loading|obstruction/i.test(issue))return 'Obstruction / encroachment';
 return 'Congestion / queues';
}
function decorateWarehouseRow(row){
 return {...row,journeyStage:journeyStageFor(row),reason:reasonFor(row)};
}
export function buildWarehouse(){
 const lookup=Object.fromEntries(sources.map(s=>[s.id,s]));
 const aggregate=[...evidence,...researchResults.observations].map((r,i)=>{
  const s=lookup[r.source], text=r.stage+' '+r.cohort+' '+s.title;
  return {...r,id:'MEASURE-'+(i+1),kind:r.label==='GOVERNMENT TARGET'?'Government target':r.label==='SURVEY-REPORTED DATA'?'Survey measure':'Published measure',type:r.stage,category:categoryFor(text),setting:settingFor(r.cohort),traffic:'Unknown',issue:'Unknown',period:r.period??s.period,region:r.region??s.region,title:s.title,url:r.url??s.url,note:r.note||s.limits};
 });
 const narratives=[...cases,...recentCases].map(c=>{
  const [category,issue,setting]=caseTags[c.id]??['Unknown','Unknown','Unknown'];
  const source=lookup[c.source];
  return {...c,category,issue,setting,kind:c.claim??'Audit case',period:c.date,traffic:'Unknown',title:source.title,url:c.url??auditCaseUrl,note:c.notes};
 });
 const fleets=stateFleet.map(f=>({...f,id:'NHM-2026-G'+f.group+'-'+f.region,type:'Operational NHM emergency response vehicles',title:'NHM-MIS, June 2026 · indicator 105',value:f.total,unit:'vehicles',kind:'Official fleet snapshot',system:'NHM',category:'General EMS',journeyStage:'Fleet readiness',note:'Includes ALS, BLS, patient transport vehicles, boats, bikes and other vehicles reported under NHM. Counts describe deployment, with no trip, response-rate or clinical denominator.'}));
 return [...trafficRecords,...narratives,...aggregate,...systemPerformance,...systemProblems,...regionalSystemEvidence,...fleets].map(row=>({city:'Unknown',district:'Unknown',setting:'Unknown',outcome:'Unknown',traffic:'Unknown',timing:Number.isFinite(row.reportedMinutes)?'Reported ambulance wait':Number.isFinite(row.value)&&row.unit==='min'?'Published minute measure':'Unavailable',...row})).map(decorateWarehouseRow);
}

export function filterWarehouse(rows,filters){
 const {query='',year='',min='',max=''}=filters;
 return rows.filter(row=>{
  for(const key of ['kind','category','city','district','setting','issue','traffic','outcome','timing','journeyStage','reason','system']){
   if(filters[key]&&row[key]!==filters[key])return false;
  }
  if(filters.region&&!row.region.split('; ').includes(filters.region))return false;
  if(year){
   if(/^Published\b/i.test(row.period??''))return false;
   const years=[...String(row.period??'').matchAll(/\b(?:19|20)\d{2}\b/g)].map(x=>Number(x[0]));
   for(const range of String(row.period??'').matchAll(/\b((?:19|20)\d{2})\s*[–-]\s*(\d{2})\b/g))years.push(Number(range[1].slice(0,2)+range[2]));
   if(row.year)years.push(row.year);
   if(!years.length||Number(year)<Math.min(...years)||Number(year)>Math.max(...years))return false;
  }
  if(min!==''||max!==''){
   const value=row.unit==='min'?row.value:row.reportedMinutes;
   if(!Number.isFinite(value))return false;
   if(min!==''&&value<Number(min))return false;
   if(max!==''&&value>Number(max))return false;
  }
  return !query||[row.type,row.cohort,row.stat,row.title,row.note,row.outcome,row.id,row.region,row.city,row.district,row.locator,row.reason,row.journeyStage,row.system].join(' ').toLowerCase().includes(query.trim().toLowerCase());
 });
}
export function rowCounts(rows,key){
 const counts=new Map();
 for(const row of rows){const val=row[key]??'Unknown';counts.set(val,(counts.get(val)??0)+1);}
 return [...counts].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]));
}

export function facetCounts(rows,filters,key){
 const counts=new Map();
 for(const row of filterWarehouse(rows,{...filters,[key]:''})){
  const values=key==='region'?row.region.split('; '):[row[key]];
  for(const value of new Set(values))if(value)counts.set(value,(counts.get(value)??0)+1);
 }
 return [...counts].sort(([a],[b])=>a.localeCompare(b));
}
