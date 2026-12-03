import {corridorCases,roadProfiles,roadSurfaces,runCorridor,corridorSeedStudy} from './corridor.mjs';
import {createRoadScene} from './traffic-scene.mjs';
import {blueprintSources,blueprintStages,blueprintCases,blueprintEntities,lifeLaneForDrill,runBlueprint,blueprintReadiness} from './blueprint-model.mjs';
import {stateFleet} from './state-fleet.mjs';
import {serviceDescriptions,systemPerformance} from './system-research.mjs';
import {buildWarehouse,filterWarehouse,rowCounts,facetCounts} from './warehouse.mjs';
import {recentCases} from './recent.mjs';
import {researchResults} from './research-results.mjs';
import {sources,evidence,cases,states,regions,extracted,auditCaseUrl} from './evidence.mjs';
import {journey,branches,categories,locations,dimensions,systems,gaps,comparison,acquisitions,roles} from './domain.mjs';
import {defaults,scenarios,variants,lastMile,simulate} from './sim.mjs';

const groups=[
 ['Research',[['overview','Run simulation','▶'],['corridor','LifeLane Traffic Lab','◎'],['research','Research home','▦'],['blueprint','EmergX 2.0 dashboard','◈'],['states','State and UT explorer','◎'],['data','Data explorer','▥'],['traffic','Traffic focus','◈'],['atlas','India emergency atlas','◎'],['systems','Existing system explorer','▤'],['categories','Emergency categories','◇'],['cases','Real patient journeys','▣'],['delays','Time and delay analytics','▥'],['journey','How response works','≋']]],
 ['Operations labs',[['access','Last-mile accessibility','⌖'],['ambulances','Ambulance resources','✚'],['hospitals','Hospital readiness','⊞'],['simulation','Simulation laboratory','◈'],['baseline','Baseline vs EmergX','⇄']]],
 ['Evidence and strategy',[['findings','Research findings','▥'],['performance','Current system & results','✓'],['problems','Problems by stage','◇'],['gaps','Gap intelligence','◉'],['compare','Technology comparison','⊟'],['sources','Sources and studies','▤'],['quality','Data quality and limits','✓'],['field','Field research toolkit','✎'],['strategy','EmergX strategy','◇']]]
];
const main=document.querySelector('#main'), nav=document.querySelector('#nav'), menu=document.querySelector('#menu');
const html=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function openSourceLinks(root){
 for(const link of root.querySelectorAll('a[href]')){
  if(/^https?:\/\//i.test(link.getAttribute('href'))){
   link.target='_blank';
   link.rel='noopener';
  }
 }
}
new MutationObserver(records=>{
 for(const record of records)for(const node of record.addedNodes)if(node instanceof Element){
  if(node.matches('a[href]')&&/^https?:\/\//i.test(node.getAttribute('href'))){node.target='_blank';node.rel='noopener';}
  openSourceLinks(node);
 }
}).observe(document.body,{childList:true,subtree:true});
openSourceLinks(document.body);
const format=(value,digits=1)=>Number.isFinite(value)?new Intl.NumberFormat('en-IN',{maximumFractionDigits:digits}).format(value):'—';
const badge=(text,amber=false)=>'<span class="tag '+(amber?'amber':'')+'">'+html(text)+'</span>';
const sourceById=Object.fromEntries(sources.map(s=>[s.id,s]));
const src=id=>'<a href="'+sourceById[id].url+'" target="_blank" rel="noopener">'+html(id)+'</a>';
const card=(body,cls='')=>'<section class="card '+cls+'">'+body+'</section>';
const heading=(title,text)=>'<div class="eyebrow">EmergX Research Observatory</div><h1>'+title+'</h1><p class="intro">'+text+'</p>';
const button=(url,label)=>'<a class="button secondary" href="'+url+'">'+label+'</a>';
const options=(items,selected)=>items.map(item=>'<option '+(item===selected?'selected':'')+'>'+html(item)+'</option>').join('');
const table=(heads,rows)=>'<div class="scroll"><table><thead><tr>'+heads.map(h=>'<th scope="col">'+html(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
const details=(title,body)=>'<details><summary>'+html(title)+'</summary>'+body+'</details>';
const bars=(entries,max=Math.max(1,...entries.map(([,v])=>v??0)))=>entries.map(([label,value,unit])=>'<div class="chartrow"><span>'+html(label)+'</span><div class="track" aria-hidden="true"><div class="fill" style="width:'+Math.max(0,value/max*100)+'%"></div></div><strong>'+format(value)+' '+html(unit)+'</strong></div>').join('');
const segment=(title,body)=>'<section class="section"><div class="sectionhead"><h2>'+title+'</h2></div>'+body+'</section>';
const download=(name,data,type)=>{
  const url=URL.createObjectURL(new Blob([data],{type}));
  const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);
};
const csv=rows=>{
  const columns=[...new Set(rows.flatMap(r=>Object.keys(r)))];
  const cell=value=>'"'+String(value==null?'':typeof value==='object'?JSON.stringify(value):value).replace(/"/g,'""')+'"';
  return [columns.join(','),...rows.map(r=>columns.map(c=>cell(r[c])).join(','))].join('\r\n');
};
function exportRows(id,rows,prefix){
  const el=document.querySelector('#'+id);
  el.innerHTML='<button type="button" class="secondary" data-format="csv">Export CSV</button><button type="button" class="secondary" data-format="json">Export JSON</button>';
  el.onclick=e=>{
    const f=e.target.dataset.format;if(!f)return;
    download(prefix+'.'+f,f==='csv'?csv(rows):JSON.stringify(rows,null,2),f==='csv'?'text/csv':'application/json');
  };
}
const pageData=(title,intro)=>{main.innerHTML=heading(title,intro)+'<div id="content"></div>';return document.querySelector('#content');};
const sourceMeta=id=>{const s=sourceById[id];return '<p class="meta">'+src(id)+' · '+html(s.period)+' · '+(s.n?format(s.n,0)+' '+html(s.unit):'Sample size unavailable')+' · '+html(s.limits)+'</p>';};
function searchable({control,items,draw,region=false,exportName}){
 control.innerHTML='<div class="toolbar"><input type="search" id="query" aria-label="Search records" placeholder="Search this collection…">'+(region?'<select id="region-filter" aria-label="Region">'+options(['All regions',...states])+'</select>':'')+'</div><div id="exports" class="toolbar"></div><div id="results" aria-live="polite"></div>';
 const run=()=>{
   const q=document.querySelector('#query').value.trim().toLowerCase(), area=document.querySelector('#region-filter')?.value;
   const filtered=items.filter(x=>(!area||area==='All regions'||regions(x).includes(area))&&JSON.stringify(x).toLowerCase().includes(q));
   document.querySelector('#results').innerHTML='<p class="meta">'+filtered.length+' matching entries</p>'+(filtered.length?draw(filtered):card('No entries match these filters.'));
   if(exportName)exportRows('exports',filtered,exportName);
 };
 control.oninput=run;run();
}
function dataExplorer(mode='all'){
 const trafficOnly=mode==='traffic', problemsOnly=mode==='problems';
 const rows=buildWarehouse(), base=trafficOnly?rows.filter(row=>['Reported congestion','Modelled traffic'].includes(row.traffic)):problemsOnly?rows.filter(row=>row.reason!=='No problem classified'&&row.kind!=='Published model'&&row.kind!=='Media summary'):rows;
 const title=trafficOnly?'Ambulances in traffic':problemsOnly?'Problems by reason and stage':'Emergency data explorer';
 main.innerHTML='<div class="explorer-head"><div><h1>'+title+'</h1><p class="muted">'+(trafficOnly?'Junction queues, highway gridlock, roadworks and hospital approaches':problemsOnly?'Reported failures and inconveniences across the ambulance journey':'Cases, timings and study results in one searchable registry')+'</p></div><div class="actions">'+button(trafficOnly?'#data':'#traffic',trafficOnly?'All emergency data':'Traffic focus')+'</div></div>'+
 '<form class="card filter-panel" id="warehouse-filter"><div class="filter-grid" id="filter-fields"></div><div class="actions"><button type="reset" class="secondary">Clear filters</button><span id="filter-count" role="status"></span></div></form>'+
 '<div id="warehouse-output"></div>';
 const form=document.querySelector('#warehouse-filter'), output=document.querySelector('#warehouse-output');
 const facets=[['journeyStage','Journey stage'],['reason','Reason group'],['category','Category'],['region','State / UT'],['city','City'],['district','District'],['setting','Area type'],['issue','Problem'],['kind','Evidence type'],['traffic','Traffic status'],['outcome','Reported impact'],['timing','Timing available'],['system','System']].filter(([key])=>base.some(row=>row[key]));
 document.querySelector('#filter-fields').innerHTML=facets.map(([key,label])=>'<label>'+label+'<select name="'+key+'"><option value="">All</option>'+'</select></label>').join('')+
 '<label>Record year<input name="year" type="number" inputmode="numeric" placeholder="Any year" min="1900" max="2100"></label><label>Min minutes<input name="min" type="number" min="0" step="any" placeholder="Recorded minute figure"></label><label>Max minutes<input name="max" type="number" min="0" step="any" placeholder="Recorded minute figure"></label><label>Search<input name="query" type="search" placeholder="Case, timing or source"></label>';
 let initialRegion=new URLSearchParams(location.hash.split('?')[1]).get('region');
 function render(){
  const selected=Object.fromEntries(new FormData(form));
  if(initialRegion){selected.region=initialRegion;initialRegion='';}
  for(const [key] of facets){
   const select=form.elements[key], current=selected[key];
   const available=facetCounts(base,selected,key);
   if(current&&!available.some(([name])=>name===current))available.push([current,0]);
   select.replaceChildren(new Option('All', ''));
   for(const [name,count] of available)select.add(new Option(name+' ('+count+')',name));
   select.value=current;
  }
  const matched=filterWarehouse(base,selected);
  const incidents=matched.filter(x=>x.events||x.kind==='Media incident report');
  const minutes=matched.filter(x=>x.unit==='min'&&Number.isFinite(x.value));
  const reported=incidents.filter(x=>x.traffic!=='Unknown');
  document.querySelector('#filter-count').textContent=format(matched.length,0)+' matching entries';
  const waits=reported.filter(x=>Number.isFinite(x.reportedMinutes));
  const summary=problemsOnly?[[matched.length,'Problem records'],[rowCounts(matched,'reason').length,'Reason groups'],[rowCounts(matched,'journeyStage').length,'Stage groups'],[incidents.length,'Individual reports']]:trafficOnly?[[reported.length,'Traffic incident reports'],[new Set(reported.map(x=>x.region)).size,'States and UTs represented'],[waits.length,'Reports with wait estimates'],[reported.filter(x=>x.outcome==='Death reported').length,'Reports mentioning a death']]:[[matched.length,'Registry entries'],[incidents.length,'Documented incidents'],[minutes.length,'Published minute measures'],[reported.length,'Traffic incident reports']];
  const chart=(name,items,unit)=>card('<h2>'+name+'</h2>'+ (items.length?bars(items.map(([label,count])=>[label,count,unit])):'<p class="muted">No matching values.</p>'));
  const mh=minutes.filter(x=>x.source==='MH-22'&&x.stat==='Mean'&&x.cohort==='Emergency');
  output.innerHTML='<div class="grid stats section">'+summary.map(([n,label])=>card('<div class="metric">'+format(n,0)+'</div><span>'+label+'</span>')).join('')+'</div>'+
    '<div class="grid section">'+chart(problemsOnly?'Reasons':'Entries by category',rowCounts(matched,problemsOnly?'reason':'category'),'')+chart('Journey stages',rowCounts(matched,'journeyStage'),'')+
    (trafficOnly?chart('Reported impact',rowCounts(reported,'outcome'),''):mh.length?card('<h2>Maharashtra journey timings</h2>'+bars(mh.map(x=>[x.stage,x.value,'min']))+sourceMeta('MH-22')):chart('Evidence types',rowCounts(matched,'kind'),''))+'</div>'+
    '<section class="section"><div class="sectionhead"><h2>'+ (trafficOnly?'Traffic records':'Filtered records')+'</h2><div id="warehouse-exports" class="actions"></div></div>'+
    (matched.length?table(['Record / problem','Reason / stage','Place / setting','Timing / value','Evidence / period'],matched.map(x=>[
      details(x.type,'<p class="meta">'+html(x.id+' · '+[x.cohort,x.stat,x.locator].filter(Boolean).join(' · '))+'</p>'+
      (x.events?'<ol class="case-timeline">'+x.events.map(([k,v])=>'<li><strong>'+html(k)+'</strong> '+html(v)+'</li>').join('')+'</ol>':'')+
      '<p>'+html(x.note)+'</p>'+(Number.isFinite(x.denominator)?'<p class="meta">Published denominator '+format(x.denominator,0)+'</p>':'')+'<p><a href="'+x.url+'" target="_blank" rel="noopener">Open original source</a></p>')+'<span class="meta">'+html(x.issue==='Unknown'?x.category:x.issue)+(x.outcome!=='Unknown'?' · '+html(x.outcome):'')+'</span>',
      html(x.reason)+'<br><span class="meta">'+html(x.journeyStage)+'</span>',
      html([x.city,x.district,x.region].filter(y=>y!=='Unknown').join(' · '))+'<br><span class="meta">'+html(x.setting)+'</span>',
      Number.isFinite(x.value)?'<strong>'+format(x.value,2)+' '+html(x.unit)+'</strong>':x.reportedMinutes?'<strong>'+html(x.waitQualifier==='More than'?'>':x.waitQualifier==='About'?'≈':'')+format(x.reportedMinutes,0)+' min</strong><br><span class="meta">Reported wait</span>':'<span class="meta">Unavailable</span>',
      html(x.kind)+'<br><span class="meta">'+html(x.period)+'</span>'
    ])):'<p class="notice">No evidence matches these filters.</p>')+
    '</section><p class="meta">Option counts reflect the other active filters. Minute ranges use the displayed figure, including a report’s approximate or minimum wait. The timing filter lets you select reported waits or published measures. Where the source does not identify the road-trip leg, it is marked unconfirmed.</p>';
  exportRows('warehouse-exports',matched,trafficOnly?'emergx-traffic':'emergx-collective-data');
 }
 form.oninput=render;
 form.onreset=()=>setTimeout(render,0);
 render();
}
function systemPerformancePage(){
 const content=pageData('Current ambulance system and results','Dispatch, pickup and facility arrival are different measures. The sources here do not establish a nationwide clinical success rate.');
 const group=systemPerformance.filter(x=>['SYS-DEPLOY','SYS-PICKUP','SYS-DROP'].includes(x.id));
 const context=x=>'<p class="meta">'+html(x.region)+' · '+html(x.period)+' · '+html(x.cohort)+'</p><p class="meta">'+html(x.note)+' <a href="'+x.url+'">Source</a></p>';
 content.innerHTML='<div class="grid">'+group.map(x=>card('<div class="metric">'+format(x.value,0)+'%</div><h2>'+html(x.type)+'</h2>'+context(x))).join('')+'</div>'+
 segment('Punjab and Haryana · facility arrival within 60 minutes',card(bars(systemPerformance.filter(x=>['SYS-DROP-PB','SYS-DROP-HR'].includes(x.id)).map(x=>[x.region,x.value,'%']),100)+'<p class="meta">January–December 2025 · timed call-to-drop records · exact state denominators not extracted. This comparison does not adjust for distance, call mix or geography. <a href="'+group[0].url+'">Moonis et al.</a></p>'))+
 segment('Audited benchmark results',card(table(['Area','Threshold','Result','Records and period'],[
  ['Rajasthan · urban','≤20 min','72.87%','229,294 of 314,672 · 2017–22'],
  ['Rajasthan · rural','≤30 min','82.95%','1,381,075 of 1,664,994 · 2017–22'],
  ['Rajasthan · desert','≤40 min','84.08%','108,748 of 129,340 · 2017–22'],
  ['Chhattisgarh · 108','≤30 min','66.01%','441,139 of 668,262 · Dec 2019–Mar 2022'],
  ['Tamil Nadu · public emergency calls','&lt;20 min','54%','About 10.74 lakh emergency calls · 2021 · rounded bins']
 ])+'<p class="meta">Thresholds, calendar periods and source clock definitions differ by audit. '+src('CAG-RJ')+' · '+src('CAG-CG')+' · '+src('CAG-TN')+'</p>'))+
 segment('What each service handles','<div class="grid">'+serviceDescriptions.map(([number,name,description,url])=>card('<h2>'+number+' · '+html(name)+'</h2><p>'+html(description)+'</p><a href="'+url+'">Source</a>')).join('')+'</div>')+
 segment('Performance evidence',card(table(['Measure','Value','Stage','Population and period','Interpretation'],systemPerformance.map(x=>[
   html(x.type),format(x.value,2)+' '+html(x.unit),html(x.journeyStage),html(x.cohort+' · '+x.period),html(x.note)+' <a href="'+x.url+'">Source</a>'
 ]))))+segment('Where the service encounters problems',card('<p>Explore call assignment delays, coverage gaps, equipment and staff shortages, congestion, access barriers, referrals and record quality in the linked registry.</p>'+button('#problems','Open Problems by stage')));
}
function stateEvidencePage(){
 const rows=buildWarehouse();
 const coverage=stateFleet.map(f=>({fleet:f,rows:rows.filter(r=>r.region.split('; ').includes(f.region))}));
 const chosen=new URLSearchParams(location.hash.split('?')[1]).get('region');
 main.innerHTML=heading('State and UT explorer','Compare reported ambulance fleets, then see which timings, traffic cases and service problems are documented for each place.')+
 '<div class="grid state-layout">'+card('<label for="state-choice">State or union territory</label><select id="state-choice">'+options(stateFleet.map(f=>f.region),stateFleet.some(f=>f.region===chosen)?chosen:'Rajasthan')+'</select><div id="state-detail"></div>')+
 card('<h2>All 36 jurisdictions</h2><div id="state-fleet-export" class="actions"></div><p class="meta">NHM operational emergency response vehicles, 30 June 2026. Select a row to explore its evidence.</p>'+
 table(['State / UT','Fleet','Traffic reports'],coverage.map(({fleet:f,rows:records})=>[
 '<button type="button" class="state-row secondary" data-region="'+html(f.region)+'">'+html(f.region)+'</button>',
 '<strong>'+format(f.total,0)+'</strong>',format(records.filter(r=>r.traffic==='Reported congestion'&&r.kind==='Media incident report').length,0)
 ])))+'</div>';
 const selector=document.querySelector('#state-choice');
 function renderState(){
  const {fleet:f,rows:records}=coverage.find(x=>x.fleet.region===selector.value);
  const traffic=records.filter(r=>r.traffic==='Reported congestion'&&r.kind==='Media incident report');
  const measures=records.filter(r=>r.kind==='Operational performance'||r.kind==='Published measure').filter(r=>/min|%/.test(r.unit??''));
  const observations=records.filter(r=>r.kind==='Audit / programme review'||r.kind==='Media summary'||r.kind==='Official deployment notice');
  const groupCounts=[['ALS',f.als,''],['BLS',f.bls,''],['Patient transport',f.ptv,''],['Other modes',f.boat+f.bike+f.other,'']];
  const stateParam='?region='+encodeURIComponent(f.region);
  document.querySelector('#state-detail').innerHTML='<div class="state-name"><h2>'+html(f.region)+'</h2><div class="metric">'+format(f.total,0)+'</div><span class="meta">NHM emergency response vehicles</span></div>'+
   bars(groupCounts)+'<p class="meta"><a href="'+f.url+'">NHM primary table</a> · 30 June 2026 · Indicator 105. A reported zero applies to this NHM table; other services may exist.</p>'+
   '<div class="actions">'+button('#traffic'+stateParam,'Traffic reports ('+traffic.length+')')+button('#problems'+stateParam,'Service problems')+button('#data'+stateParam,'All state evidence')+'</div>'+
   '<div class="section"><h3>Response and care measures</h3>'+ (measures.length?table(['Measure','Published value','Scope'],measures.slice(0,12).map(r=>['<a href="'+r.url+'">'+html(r.type)+'</a>',format(r.value,2)+' '+html(r.unit),html(r.region+' · '+r.period)])):'<p class="meta">The collection has no selected timing or rate for this jurisdiction. Fleet size cannot establish a success rate.</p>')+'</div>'+
   '<div class="section"><h3>Traffic and service evidence</h3>'+([...observations,...traffic].length?[...observations,...traffic].slice(0,6).map(r=>details(r.type,'<p>'+html(r.note)+'</p><p class="meta">'+html(r.period)+' · <a href="'+r.url+'">Source</a></p>')).join(''):'<p class="meta">No local traffic case or service observation is indexed for this jurisdiction.</p>')+'</div>';
  document.querySelectorAll('.state-row').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.region===f.region)));
 }
 selector.onchange=renderState;
 document.querySelectorAll('.state-row').forEach(b=>b.onclick=()=>{selector.value=b.dataset.region;renderState();selector.focus();});
 exportRows('state-fleet-export',stateFleet,'emergx-nhm-fleet-june-2026');
 renderState();
}
function overview(){
 const fleetTotal=stateFleet.reduce((sum,row)=>sum+row.total,0);
 const records=buildWarehouse();
 const congestion=records.filter(r=>r.kind==='Media incident report'&&r.traffic==='Reported congestion');
 main.innerHTML='<section class="hero research-hero"><div class="eyebrow">India · Emergency response research</div><h1>From the emergency call<br>to the hospital door</h1><p>Explore how ambulance fleets, road delays and hospital access shape emergency journeys across India.</p><div class="actions"><a href="#blueprint" class="button">Open EmergX 2.0</a><a href="#states" class="button secondary">Explore the states</a><a href="#traffic" class="button secondary">Study traffic delays</a></div>'+
 '<div class="hero-stats"><div><strong>36</strong><span>States and union territories</span></div><div><strong>'+format(fleetTotal,0)+'</strong><span>NHM response vehicles · Jun 2026</span></div><div><strong>'+congestion.length+'</strong><span>Reported congestion incidents</span></div></div></section>'+
 segment('Follow the response journey','<div class="grid guide-grid">'+[
 ['systems','1. How the system works','Compare 108, 102, 112 and highway response.'],
 ['states','2. Where service is available','See the reported fleet and field evidence for each jurisdiction.'],
 ['traffic','3. What happens on the road','Trace queues, roadworks, parking and other barriers.'],
 ['problems','4. Where patients face delays','Group problems by reason and stage, from dispatch to handover.'],
 ['performance','5. What the system achieves','Compare like-for-like timing measures and reported thresholds.'],
 ['findings','6. What the evidence supports','Read the key findings and the gaps that remain.']
 ].map(([id,title,body])=>'<a class="card guide-card" href="#'+id+'"><h3>'+title+'</h3><p>'+body+'</p></a>').join('')+'</div>')+segment('Explore the full observatory',card('<div class="page-directory">'+groups.map(([group,links])=>'<div><h3>'+group+'</h3>'+links.filter(([id])=>id!=='overview').map(([id,label])=>'<a href="#'+id+'">'+html(label)+'</a>').join('')+'</div>').join('')+'</div>'));
}

function sourceLibrary(){
 searchable({control:pageData('Sources and studies','Search primary studies, official documents and acquisition entry points.'),items:sources,region:true,exportName:'emergx-sources',draw:items=>card(items.map(s=>details(s.id+' · '+s.title,'<p>'+html(s.authors)+' · Published '+html(s.published)+' · Observed '+html(s.period)+'</p><p>'+html(s.region)+' · '+html(s.method)+' · '+html(s.identifier)+'</p><p>'+html(s.variables)+'</p><p>'+html(s.limits)+' '+html(s.access)+'</p>'+sourceMeta(s.id))).join(''))});
}
function caseLibrary(){
 searchable({control:pageData('Real patient journeys','Search by state, incident, or rescue issue. Each case shows its source and which timings were reported.'),items:[...recentCases,...cases],region:true,exportName:'emergx-patient-journeys',draw:items=>items.map(c=>{
 if(c.claim)return card(badge(c.claim)+'<h2>'+html(c.type)+'</h2><p class="meta">'+html(c.district+' · '+c.region+' · '+c.date)+'</p><ol class="case-timeline">'+c.events.map(([label,value])=>'<li><strong>'+html(label)+'</strong><p>'+html(value)+'</p></li>').join('')+'</ol><details><summary>What this source can tell us</summary><p>'+html(c.notes)+'</p></details><p><a href="'+c.url+'" target="_blank" rel="noopener">Read the original case account</a></p>');
 const duration=(Date.parse(c.events.at(-1)[1])-Date.parse(c.events[0][1]))/60000;
 return card(badge('Verified individual record')+' '+badge('Audit flagged',true)+'<h2>'+c.id+' · '+html(c.type)+'</h2><p>'+html(c.district)+' · '+html(c.date)+' · '+html(c.location)+' · '+html(c.transport)+'</p>'+table(['Recorded event','Original timestamp (IST)'],c.events.map(([stage,time])=>[html(stage),html(time)]))+'<p>Recorded call-to-scene interval '+format(duration,2)+' min. Excluded from performance calculations.</p><p>'+html(c.notes)+'</p><p class="meta"><a href="'+auditCaseUrl+'">CAG Tamil Nadu, Table 3.6</a> · 2021 · 1 case</p>');
 }).join('<div class="section"></div>')});
}
function delayPage(){
 const content=pageData('Time and delay analytics','Filter the extracted observations. Statistical comparisons require matching event definitions, cohorts and observation periods.');
 content.innerHTML='<div class="toolbar"><select id="delay-source" aria-label="Dataset">'+options(['All datasets',...new Set(evidence.map(e=>e.source))])+'</select><input id="delay-query" type="search" aria-label="Filter measures" placeholder="Filter stage, cohort or statistic…"></div><div class="toolbar" id="delay-export"></div><div id="delay-results"></div>';
 const update=()=>{
  const id=document.querySelector('#delay-source').value,q=document.querySelector('#delay-query').value.toLowerCase();
  const items=evidence.filter(e=>(id==='All datasets'||id===e.source)&&[e.stage,e.cohort,e.stat].join(' ').toLowerCase().includes(q));
  const mh=items.filter(e=>e.source==='MH-22');
  document.querySelector('#delay-results').innerHTML=(mh.length?card('<h2>Maharashtra stage means</h2>'+bars(mh.map(e=>[e.stage+' · '+e.cohort,e.value,e.unit]))+sourceMeta('MH-22')):'')+
  segment('Extracted statistics',card(table(['Source','Stage / interval','Cohort','Statistic','Value','Locator / label'],items.map(e=>[src(e.source),html(e.stage),html(e.cohort),html(e.stat),format(e.value,2)+' '+html(e.unit),html(e.locator)+'<br>'+badge(e.label)]))))+
  '<p class="notice">Comparable median, P90 and phase-specific sample sizes remain unavailable for most dispatch intervals. An onset-to-door median and a call-to-scene threshold describe different endpoints.</p>';
  exportRows('delay-export',items.map(e=>({...e,period:sourceById[e.source].period,url:sourceById[e.source].url})), 'emergx-published-statistics');
 };content.oninput=update;update();
}
const cities=[
 ['Jaipur','Jaipur','Rajasthan',26.91,75.79],['New Delhi','New Delhi','Delhi',28.61,77.21],
 ['Mumbai','Mumbai City','Maharashtra',19.08,72.88],['Pune','Pune','Maharashtra',18.52,73.86],
 ['Ahmedabad','Ahmedabad','Gujarat',23.02,72.57],['Chennai','Chennai','Tamil Nadu',13.08,80.27],
 ['Villupuram','Villupuram','Tamil Nadu',11.94,79.49],['Bengaluru','Bengaluru Urban','Karnataka',12.97,77.59],
 ['Hyderabad','Hyderabad','Telangana',17.39,78.49],['Visakhapatnam','Visakhapatnam','Andhra Pradesh',17.69,83.22],
 ['Lucknow','Lucknow','Uttar Pradesh',26.85,80.95],['Patna','Patna','Bihar',25.61,85.14],
 ['Bathinda','Bathinda','Punjab',30.21,74.95],['Gurugram','Gurugram','Haryana',28.46,77.03],
 ['Kochi','Ernakulam','Kerala',9.93,76.27],['Kolkata','Kolkata','West Bengal',22.57,88.36],
 ['Guwahati','Kamrup Metropolitan','Assam',26.14,91.74],['Ranchi','Ranchi','Jharkhand',23.34,85.31],
 ['Panaji','North Goa','Goa',15.49,73.83],['Shillong','East Khasi Hills','Meghalaya',25.58,91.89],
 ['Leh','Leh','Ladakh',34.15,77.57],['Shimla','Shimla','Himachal Pradesh',31.10,77.17]
];
function atlas(){
 const content=pageData('India emergency atlas','Browse regional evidence and example city locations. The map is schematic and uses public city reference points.');
 content.innerHTML='<div class="grid overview-grid">'+card('<div class="toolbar"><label><input type="checkbox" id="cities-layer" checked> City reference points</label><label><input type="checkbox" id="evidence-layer"> Evidence regions only</label></div><div class="map" id="map-region"></div><p class="meta">City reference coordinates are approximate. Coverage boundaries, facility coordinates and routing layers are unavailable.</p>')+card('<label class="field">State or union territory<select id="map-state">'+options(states,'Rajasthan')+'</select></label><label class="field">District / city<select id="map-city"></select></label><div id="map-evidence"></div>')+'</div>'+segment('District comparison',card('<div class="toolbar"><select id="compare-city" aria-label="District to compare">'+options(cities.map(c=>c[0]),'Chennai')+'</select></div><div id="city-comparison"></div>'));
 const state=document.querySelector('#map-state'), city=document.querySelector('#map-city');
 function draw(){
  const supported=cities.filter(c=>c[2]===state.value);
  if(![...city.options].some(o=>o.value===city.value)||city.dataset.state!==state.value){
   city.innerHTML=options(['All listed districts',...supported.map(c=>c[1])]); city.dataset.state=state.value;
  }
  const entries=sources.filter(s=>regions(s).includes(state.value));
  const points=document.querySelector('#cities-layer').checked?cities.filter(c=>!document.querySelector('#evidence-layer').checked||sources.some(s=>regions(s).includes(c[2]))):[];
  document.querySelector('#map-region').innerHTML='<svg viewBox="0 0 600 520" preserveAspectRatio="none" aria-label="Schematic city point map" role="img"><defs><pattern id="grain" width="60" height="52" patternUnits="userSpaceOnUse"><path d="M60 0H0V52" fill="none" stroke="#9aafce" stroke-opacity=".28"/></pattern></defs><rect width="600" height="520" fill="url(#grain)"/><text x="30" y="38" fill="#46658b" font-size="14">INDIA · CITY REFERENCE POINTS</text><text x="40" y="470" fill="#587897" font-size="13">Arabian Sea</text><text x="400" y="365" fill="#587897" font-size="13">Bay of Bengal</text></svg>'+points.map(([name,district,region,lat,lon])=>'<button class="point" title="'+html(name)+'" aria-label="'+html(name)+'" aria-pressed="'+(region===state.value&&[district,'All listed districts'].includes(city.value))+'" data-city="'+html(name)+'" style="left:'+((lon-66)/32*100)+'%;top:'+((37-lat)/31*100)+'%"></button>').join('');
  document.querySelector('#map-evidence').innerHTML='<h2 class="section">'+html(state.value)+'</h2><p class="meta">'+(city.value==='All listed districts'?'Regional source availability':'Selected district '+html(city.value)+' · source coverage may be state-wide')+'</p>'+(entries.length?entries.map(s=>'<p>'+src(s.id)+' · '+html(s.title)+'</p>').join(''):'<p class="notice">No region-specific source in this release.</p>');
  const other=cities.find(c=>c[0]===document.querySelector('#compare-city').value);
  document.querySelector('#city-comparison').innerHTML=table(['Area','Published evidence in registry','Comparable district P90'],[[html(city.value==='All listed districts'?state.value:city.value),entries.map(s=>src(s.id)).join(' · ')||'Unavailable','Unavailable'],[html(other[1]),sources.filter(s=>regions(s).includes(other[2])).map(s=>src(s.id)).join(' · ')||'Unavailable','Unavailable']]);
 }
 content.onchange=draw;
 content.onclick=e=>{const name=e.target.dataset.city;if(!name)return;const c=cities.find(item=>item[0]===name);state.value=c[2];draw();city.value=c[1];draw();};
 draw();
}
function systemsPage(){
 const content=pageData('Existing system explorer','Trace the agencies involved in intake, dispatch, rescue, transport and receiving care.');
 content.innerHTML=card('<h2>Reference architecture</h2><div class="steps">'+['Witness or facility','112 ERC / 108 / 1033','Police, fire and medical dispatch','Crew and rescue','Receiving facility','Referral and fleet release'].map(x=>'<span class="step">'+x+'</span>').join('')+'</div><p class="meta">Conceptual interaction map. Specific call transfers and shared systems vary by contract and jurisdiction. '+src('112')+' · '+src('NHM')+' · '+src('RAJ')+'</p>')+'<div class="section" id="system-content"></div>';
 searchable({control:document.querySelector('#system-content'),items:systems,draw:rows=>card(table(['System','Geography','Evidence status','Role','Source'],rows.map(r=>[...r.slice(0,-1).map(html),src(r.at(-1))])))});
}
function categoriesPage(){
 const content=pageData('Emergency category explorer','Use clinical category, location and operational constraints as independent dimensions.');
 searchable({control:content,items:Object.entries(categories).flatMap(([group,values])=>values.split('|').map(value=>({group,value}))).concat(locations.map(value=>({group:'Location',value})),dimensions.map(value=>({group:'Operational dimension',value}))),exportName:'emergx-taxonomy',draw:items=>card(table(['Dimension','Classification'],items.map(x=>[html(x.group),html(x.value)])))});
}
function journeyPage(){
 const content=pageData('Emergency journey explorer','T00–T34 define event labels for research. Events can repeat, overlap, occur out of order or be absent.');
 content.innerHTML='<div class="grid overview-grid">'+card('<label class="field">Select event<select id="event-choice">'+options(journey.map(e=>e.id+' · '+e.name))+'</select></label><div id="event-info"></div>')+card('<label class="field">Select operational exception<select id="branch-choice">'+options(branches.map(b=>b[0]))+'</select></label><div id="branch-info"></div>')+'</div>'+segment('Jaipur road versus gully',card('<p>Rajasthan’s Integrated Ambulance Project documents a unified command centre. The local interface between 112, 108 and rescue depends on the incident and must be confirmed with providers. A gully may separate the vehicle stop from crew contact and require a separate extraction route.</p><div class="actions">'+button('#access','Model a 300 m access route')+button('#systems','Explore Rajasthan systems')+'</div>'+sourceMeta('RAJ')))+segment('Event register',card(table(['Event','Phase','Responsible roles'],journey.map(e=>[html(e.id+' · '+e.name),html(e.phase),html(e.actor)]))));
 const update=()=>{
  const j=journey[document.querySelector('#event-choice').selectedIndex],b=branches[document.querySelector('#branch-choice').selectedIndex];
  document.querySelector('#event-info').innerHTML='<p>'+html(j.actor)+'</p>'+table(['Input','Output','Communication / tools'],[[html(j.input),html(j.output),html(j.technology)]])+'<p class="meta">Reference workflow. Event-level duration, variability and failure probability unavailable in the current registry.</p>';
  document.querySelector('#branch-info').innerHTML='<p><strong>'+b[1]+'</strong> · '+html(b[2])+'</p><p class="meta">Research branch to validate with local operating procedures.</p>';
 };content.onchange=update;update();
}
function accessPage(){
 const content=pageData('Last-mile accessibility lab','Estimate the separation between vehicle arrival, crew contact and patient return to the ambulance.');
 const controls=[['distance','One-way distance (m)',0,1500,10,300],['walk','Responder walking speed (m/s)',.2,2.5,.05,1.2],['carry','Extraction speed (m/s)',.1,1.5,.05,.55],['block','Obstructions total (min)',0,30,1,2]];
 content.innerHTML='<div class="grid overview-grid">'+card('<h2>Route assumptions</h2>'+controls.map(([id,label,min,max,step,value])=>'<label class="field line">'+label+'<input id="'+id+'" type="range" min="'+min+'" max="'+max+'" step="'+step+'" value="'+value+'"><output for="'+id+'"></output></label>').join(''))+card('<h2>Estimated added time</h2>'+badge('Engineering estimate')+'<div id="access-results"></div>')+'</div>'+segment('Capture points in field research',card('<div class="steps">'+['Patient location','Vehicle-accessible point','Crew walking route','Extraction route','Rendezvous point','Rescue access'].map(x=>'<span class="step">'+x+'</span>').join('')+'</div><p>Measure each route independently in the field. This calculator uses one distance and splits obstruction time equally between contact and extraction.</p>'+button('#field','Open field research toolkit')));
 const update=()=>{
  const [distance,walk,carry,block]=controls.map(([id])=>{const a=document.getElementById(id);a.nextElementSibling.value=a.value;return +a.value;});
  const m=lastMile(distance,walk,carry,block);
  document.querySelector('#access-results').innerHTML=bars([['Vehicle stop to contact',m.contact,'min'],['Extraction movement',m.extraction,'min']])+'<div class="metric">'+format(m.contact+m.extraction)+' min</div><p class="meta">Distance ÷ speed ÷ 60 plus obstruction. Estimate excludes clinical care, equipment setup and rescue wait. Sample and period unavailable.</p>';
 };content.oninput=update;update();
}
function opsPage(hospital){
 const content=pageData(hospital?'Hospital readiness analytics':'Ambulance resource analytics',hospital?'Inspect published referral evidence and test handover capacity in the simulation.':'Inspect dispatch evidence and explore synthetic fleet utilization and staffing.');
 const list=evidence.filter(e=>hospital?(e.stage==='Referral'||e.stage==='Handover'):(e.stage==='Call volume'||e.stage==='Call to pickup location'));
 content.innerHTML=card(table(['Dataset','Measure','Statistic','Value','Period'],list.map(e=>[src(e.source),html(e.cohort),html(e.stat),format(e.value,2)+' '+html(e.unit),html(sourceById[e.source].period)])))+segment('Coverage and limitations',card(hospital?'<p>Live staffed capacity, acceptance acknowledgments and facility diversion times are unavailable. Tamil Nadu audit findings describe reasons recorded on transfers. The Maharashtra study reports handover as an aggregate interval.</p>'+sourceMeta('CAG-TN'):'<p>Local station locations, duty rosters and time-at-risk denominators remain unavailable. A call or deployment count alone cannot establish resource utilization.</p>'+sourceMeta('PH-25')))+segment('Test capacity assumptions',button('#simulation',hospital?'Open hospital queue simulation':'Open fleet queue simulation'));
}
const fields=[
 ['seed','Random seed',0,4294967295,1],['demand','Demand per hour',.1,300,.1],['ambulances','Ambulances',1,500,1],['zones','Ambulance zones',1,50,1],['operators','Call operators',1,100,1],['dispatch','Base dispatch processing (min)',.1,60,.1],['comm','Location and communication (min)',0,60,.1],['traffic','Traffic multiplier',.2,5,.1],['closures','Closure travel penalty (%)',0,300,1],['distance','Typical drive to scene (km)',0,150,1],['access','Patient distance from road (m)',0,3000,1],['walk','Walking speed (m/s)',.1,3,.1],['carry','Extraction speed (m/s)',.1,2,.05],['obstruction','Access obstructions (min)',0,120,.1],['rescue','Rescue/extraction overhead (min)',0,120,.1],['hospital','Hospital distance (km)',1,250,1],['capacity','Hospital handover slots',1,100,1],['handover','Base handover duration (min)',.1,180,.1],['severe','Severe cases (%)',0,100,1],['equipment','Equipment availability (%)',0,100,1],['referral','Referral probability (%)',0,100,1],['availability','Fleet queue timeout (min)',0,240,1],['recognition','Base incident-to-call time (min)',0,240,.1]
];
const metricNames={response:'Call to vehicle arrival',contact:'Call to physical contact',hospital:'Call to first hospital',handover:'Call to handover complete',appropriate:'Call to capable hospital proxy'};
const simCaption='Synthetic discrete-event queue model · assumptions are adjustable · no clinical outcome model or empirical calibration.';
function histogram(incidents){
 const times=incidents.map(x=>x.contact).filter(Number.isFinite);
 if(!times.length)return '<p>No served contact times.</p>';
 const max=times.reduce((m,x)=>Math.max(m,x),1), width=max/10;
 const bins=Array(10).fill(0);
 for(const t of times)bins[Math.min(9,Math.floor(t/width))]++;
 return bars(bins.map((v,i)=>[format(i*width)+'–'+format((i+1)*width)+' min',v,'cases']));
}
function simulationPage(compare){
 const content=pageData(compare?'Baseline versus EmergX':'Simulation laboratory',compare?'Compare queue and travel outcomes on the same generated incident population. Intervention parameters are assumptions.':'Generate incident arrivals, process calls, allocate vehicles and queue at receiving hospitals.');
 content.innerHTML=card('<form id="sim-form"><div class="toolbar"><label class="field">Scenario<select id="scenario">'+options(Object.keys(scenarios),compare?'Narrow gully':'Empty major road')+'</select></label><label class="field">Incident count<select name="n">'+options(['100','1000','10000','100000'],'1000')+'</select></label>'+(compare?'<label class="field">Intervention<select id="intervention">'+options(Object.keys(variants).slice(1),'Combined EmergX')+'</select></label>':'')+'</div><details><summary>Adjust model assumptions</summary><div class="fields section">'+fields.map(([name,label,min,max,step])=>'<label class="field">'+label+'<input required type="number" name="'+name+'" min="'+min+'" max="'+max+'" step="'+step+'"></label>').join('')+'</div></details><div class="actions section"><button type="submit">'+(compare?'Compare runs':'Run simulation')+'</button><span id="sim-status" role="status"></span></div></form><p class="meta">'+simCaption+'</p>')+'<div id="sim-output" class="section"></div>';
 const form=document.querySelector('#sim-form'), scenario=document.querySelector('#scenario'), output=document.querySelector('#sim-output');
 function preset(){
  const values={...defaults,...scenarios[scenario.value]};
  for(const [name] of fields)form.elements[name].value=values[name];
 }
 function run(){
  if(!form.reportValidity())return;
  const params=Object.fromEntries([...new FormData(form)].map(([k,v])=>[k,+v]));
  const choice=compare?document.querySelector('#intervention').value:'Existing baseline';
  const status=document.querySelector('#sim-status');
  status.textContent='Running…';
  form.querySelector('button').disabled=true;
  setTimeout(()=>{
   try{
    const a=simulate(params), b=compare?simulate(params,choice):null;
    const meta='<p class="meta">'+simCaption+' n='+format(params.n,0)+' · seed '+params.seed+' · '+html(scenario.value)+' · simulated elapsed '+format(a.horizon/60)+' hours.</p>';
    let result;
    if(b){
      const both=a.incidents.filter((x,i)=>Number.isFinite(x.contact)&&Number.isFinite(b.incidents[i].contact));
      const paired=both.length?both.reduce((sum,x)=>sum+x.contact-b.incidents[x.id-1].contact,0)/both.length:null;
      result=card(badge('Synthetic simulation')+'<h2>Controlled comparison</h2>'+table(['Measure','Baseline median (min)','Intervention median (min)','Median reduction (min)','Baseline P90','Intervention P90'],Object.keys(metricNames).map(k=>{const x=a.metrics[k],y=b.metrics[k];return [metricNames[k],format(x.p50),format(y.p50),format(Number.isFinite(x.p50)&&Number.isFinite(y.p50)?x.p50-y.p50:null),format(x.p90),format(y.p90)];}))+'<p>Paired mean contact reduction '+format(paired)+' min across '+format(both.length,0)+' jointly served incidents. Negative values indicate slower modeled contact.</p><p>Unserved baseline '+format(a.unserved,0)+' · intervention '+format(b.unserved,0)+'</p><p>Assumed multipliers and overhead '+html(JSON.stringify(variants[choice]))+'</p>'+meta)+segment('Stage differences',card(table(['Stage','Baseline mean','Intervention mean'],a.stageMeans.map((s,i)=>[html(s.stage),format(s.mean),format(b.stageMeans[i].mean)]))+meta));
    }else{
      result=card(badge('Synthetic simulation')+'<h2>Journey intervals</h2>'+table(['Minutes from call','Valid N','Mean','Median','P90','P95','Missing %'],Object.entries(a.metrics).map(([key,m])=>[metricNames[key],format(m.n,0),format(m.mean),format(m.p50),format(m.p90),format(m.p95),format(m.missing)]))+meta)+
      '<div class="grid overview-grid section">'+card('<h2>Physical contact distribution</h2>'+histogram(a.incidents)+meta)+card('<h2>Operational load</h2>'+bars(Object.entries(a.utilization).map(([k,v])=>[k,v*100,'%']),100)+'<p>Queue peaks · operators '+a.peaks.operators+' · vehicles '+a.peaks.fleet+' · hospital '+a.peaks.hospital+'</p><p>Unserved '+format(a.unserved,0)+' · completed per simulated hour '+format(a.throughput)+'</p>'+meta)+'</div>'+
      segment('Mean stage durations among served incidents',card(bars(a.stageMeans.map(s=>[s.stage,s.mean,'min']))+meta));
    }
    output.innerHTML=result+'<div class="actions section" id="sim-exports"><button id="export-run">Export run report</button><button class="secondary" id="export-incidents">Export synthetic incidents CSV</button></div><p class="meta">The appropriate-hospital proxy adds a simplified referral delay. Definitive treatment time is unavailable. Median gaps can reflect different served populations.</p>';
    document.querySelector('#export-run').onclick=()=>{
      const summary=({incidents,...rest})=>rest;
      download('emergx-synthetic-run.json',JSON.stringify({label:'SYNTHETIC SIMULATION',params,choice,assumptions:variants[choice],baseline:summary(a),intervention:b&&summary(b)},null,2),'application/json');
    };
    document.querySelector('#export-incidents').onclick=()=>{
      const rows=a.incidents.map((j,i)=>({label:'SYNTHETIC SIMULATION',seed:params.seed,incident:j.id,state:j.state,zone:j.zone,response:j.response,contact:j.contact,handover:j.handover,...(b?{intervention:b.incidents[i].state,interventionContact:b.incidents[i].contact}:{})}));
      download('emergx-synthetic-incidents.csv',csv(rows),'text/csv');
    };
    status.textContent='Run complete';
   }catch(error){status.textContent='Run failed. Check the inputs.';console.error(error);}
   finally{form.querySelector('button').disabled=false;}
  },20);
 }
 scenario.onchange=preset;form.onsubmit=e=>{e.preventDefault();run();};preset();
}
function findingsPage(){
 const {observations,findings,stageCoverage,calibration}=researchResults;
 const content=pageData('Research findings and evidence','Inspect audited response distributions, area-specific contract thresholds, workload counts and the limits of comparison.');
 content.innerHTML='<div class="grid">'+findings.map(f=>card('<h2>'+html(f.title)+'</h2><p>'+html(f.finding)+'</p><p class="meta">Cohort '+format(f.n,0)+' · '+html(f.period)+'</p><p class="meta">'+html(f.limit)+'</p><p>'+f.source.map(src).join(' · ')+'</p>')).join('')+'</div>'+
 segment('Extracted measures',card('<div class="toolbar"><select id="research-state" aria-label="Jurisdiction">'+options(['All areas',...states,'National','Multistate'])+'</select><select id="research-type" aria-label="Evidence type">'+options(['All types',...new Set(observations.map(o=>o.label))])+'</select><input type="search" id="research-query" aria-label="Filter measures and periods" placeholder="Stage, cohort, period or source…"><button id="research-reset" class="secondary">Reset</button></div><div class="toolbar" id="research-export"></div><div id="research-table"></div>'))+
 segment('State evidence coverage',card(table(['Jurisdiction','Region-specific sources','New operational measures','Stop to contact','Extraction','Readiness acknowledgement'],stageCoverage.map(r=>[html(r.region),r.studySourceIds.map(src).join(' · ')||'Unavailable',r.quantitativeStageMeasures||'—',html(r.vehicleStopToContact),html(r.extraction),html(r.readinessAcknowledgement)]))+'<p class="meta">Counts are registry entries. Multistate measure totals can appear in multiple rows.</p>'))+
 segment('Calibration diagnostic',card(table(['Dataset','Fit threshold','Checked threshold','Observed','Predicted','Error (pp)'],calibration.flatMap(c=>c.holdouts.map(o=>[src(c.fit.source),c.fit.minutes+' min',o.minutes+' min',format(o.observed*100,2)+'%',format(o.predicted*100,2)+'%',format(o.errorPp,2)])))+'<p class="meta">Exponential fit to one reported threshold, checked at other points in the same audit distribution. This is a model diagnostic. The queue simulator remains uncalibrated.</p>'));
 const state=document.querySelector('#research-state'),type=document.querySelector('#research-type'),query=document.querySelector('#research-query');
 function update(){
  const q=query.value.trim().toLowerCase();
  const result=observations.filter(o=>(state.value==='All areas'||o.region.split('; ').includes(state.value))&&(type.value==='All types'||o.label===type.value)&&[o.source,o.stage,o.cohort,o.period,o.stat,o.district,o.note].join(' ').toLowerCase().includes(q));
  const bins=result.filter(o=>o.source==='CAG-CG'&&o.stat==='Published bin count');
  const graph=bins.length?'<h3>Chhattisgarh reported response bins</h3>'+bars(bins.map(o=>[o.upper===null?'Above '+o.lower+' min':o.lower+'–'+o.upper+' min',o.value,'cases']))+sourceMeta('CAG-CG'):'';
  document.querySelector('#research-table').innerHTML='<p class="meta">'+result.length+' measures match. Each row retains its original denominator.</p>'+graph+(result.length?table(['Source and period','Measure and cohort','Value','Numerator / denominator','Evidence and locator'],result.map(o=>[src(o.source)+'<br>'+html(o.period),html(o.stage+' · '+o.cohort+(o.district?' · '+o.district:''))+'<br>'+html(o.stat)+(o.threshold?' · '+o.threshold+' min':''),format(o.value,2)+' '+html(o.unit),format(o.numerator,0)+' / '+format(o.denominator,0),badge(o.label)+'<br>'+html(o.locator)+'<br>'+html(o.note)])):'<p class="notice">Insufficient evidence for these filters.</p>');
  exportRows('research-export',result,'emergx-research-measures');
 }
 content.oninput=update;
 document.querySelector('#research-reset').onclick=()=>{state.selectedIndex=0;type.selectedIndex=0;query.value='';update();};
 update();
}
function gapPage(){
 searchable({control:pageData('Gap intelligence','Prioritize by strength of evidence, plausible impact, frequency and implementation feasibility.'),items:gaps,exportName:'emergx-gap-registry',draw:rows=>card(rows.map(([id,title,group,stage,strength,impact,feasible,frequency,source,action,stakeholder,validation])=>details(id+' · '+title,'<p>'+badge(group)+' · '+html(stage)+'</p>'+table(['Evidence strength','Potential impact','Feasibility','Frequency'],[[strength,impact,feasible,frequency].map(html)])+'<p>'+html(action)+'</p><p><strong>Stakeholders</strong> '+html(stakeholder)+'</p><p><strong>Validation</strong> '+html(validation)+'</p>'+sourceMeta(source))).join(''))});
}
function comparePage(){
 const content=pageData('Competitor and government comparison','Compare proposed functionality with documented public and provider capabilities.');
 searchable({control:content,items:comparison,exportName:'emergx-technology-comparison',draw:rows=>card(table(['Capability','Existing system','Evidence status','Integration or validation','Source'],rows.map(r=>[...r.slice(0,-1).map(html),src(r.at(-1))])))});
}
function qualityPage(){
 const content=pageData('Data quality and limitations','Source periods, event definitions, denominators and access conditions govern comparisons.');
 content.innerHTML='<div class="grid">'+card('<h2>Aggregate coverage</h2><p>The 2021 Tamil Nadu audit describes approximately 17.43 lakh ambulance call records. These may include repeat calls and transfers. The cases in this registry are drawn from the audit.</p>'+sourceMeta('CAG-TN'))+card('<h2>Validation status</h2><p>The reported 196 km in one audit case implies about 859 km/h using its logged travel times. The case is retained with a quality flag. Population-level deduplication and overlap checks require underlying records.</p>'+button('#cases','Open audit examples'))+card('<h2>Unmeasured intervals</h2><p>Jaipur curb-to-contact, extraction, local queues, hospital acceptance and definitive treatment linkage require primary event data.</p>'+button('#field','Open collection tools'))+'</div>'+
 segment('Dataset acquisition tracker',card(table(['Dataset','Custodian','Status','Request scope','Link'],acquisitions.map(r=>[...r.slice(0,-1).map(html),src(r.at(-1))]))+'<div class="actions section"><button id="acquisition-download">Download acquisition tracker</button><button class="secondary" id="request-download">Download draft request</button></div>'));
 document.querySelector('#acquisition-download').onclick=()=>download('emergx-acquisitions.csv',csv(acquisitions.map(([dataset,custodian,status,scope,id])=>({dataset,custodian,status,scope,url:sourceById[id].url}))),'text/csv');
 document.querySelector('#request-download').onclick=()=>download('emergx-research-data-request.txt','To the research data custodian\n\nWe seek a de-identified export for emergency journey research, preferably 2024–2026 or the most recent available period. Please provide a data dictionary, sample coverage, clock definitions and a data-use agreement. Requested fields include pseudonymous incident/dispatch IDs, coarse district and location type, acuity, event timestamps T00–T34 where collected, disposition, vehicle type, facility capability and referral linkage. Exclude names, contact details, exact home coordinates and free text containing identifiers. Please describe disclosure thresholds, permissions, secure delivery and any required ethics approval. We can first review a synthetic schema or data dictionary.\n','text/plain');
}
function fieldPage(){
 const content=pageData('Field research toolkit','Generate interview prompts and a structured observation sheet for role-specific fieldwork.');
 content.innerHTML=card('<label class="field">Interview role<select id="role">'+options(Object.keys(roles))+'</select></label><div id="prompts"></div><div class="actions"><button id="field-questions">Download questionnaire</button><button class="secondary" id="field-observation">Download observation CSV</button></div><p class="meta">Capture only authorized observations. Use project IDs and coarse geography. Separate observed, device-generated, recalled and missing times.</p>');
 const role=document.querySelector('#role');
 const update=()=>document.querySelector('#prompts').innerHTML='<ol>'+roles[role.value].map(q=>'<li class="list-item">'+html(q)+'</li>').join('')+'</ol>';
 role.onchange=update;update();
 document.querySelector('#field-questions').onclick=()=>download('emergx-interview.txt',role.value+' field interview\n\n'+roles[role.value].map((q,i)=>(i+1)+'. '+q).join('\n'),'text/plain');
 document.querySelector('#field-observation').onclick=()=>download('emergx-field-observations.csv',csv(journey.map(j=>({incident_id:'',district:'',location_type:'',event:j.id,event_name:j.name,observed_time:'',timezone:'',clock_source:'',confidence:'',missing_reason:'',distance_m:'',barrier:'',observer_role:role.value}))),'text/csv');
}
function strategy(){
 const content=pageData('EmergX strategy','A Jaipur pilot can test whether access-point and handover logging close gaps in the current evidence.');
 const findings=[
 ['Start with paired operational clocks','Capture T12, T14 and T18 using a common time base. Recruit at least two local ambulance partners if authorized and include road, gully and high-rise sites.'],
 ['Measure before building','Compare data completeness, curb-to-contact and extraction under the current process first. Stratify by incident context and document clock error and route constraints.'],
 ['Test an intervention with existing dispatch','Evaluate whether recording a vehicle stop and rendezvous point reduces errors or adds dispatch burden. Preserve local clinical and rescue decision authority.'],
 ['Set decision criteria','Proceed only after pre-specified timing, data completeness, safety and implementation criteria are met. Review uncertainty and negative effects before expansion.']
 ];
 content.innerHTML='<div class="grid">'+findings.map(([t,d])=>card('<h2>'+t+'</h2><p>'+d+'</p>')).join('')+'</div>'+segment('Ideathon evidence brief',card('<p>India already has 112 orchestration, state ambulance dispatch and documented feeder and referral programmes. A focused research premise is whether separate observable contact and extraction clocks reveal locally actionable delays. Use the narrow-gully calculator and paired simulation as demonstrations of sensitivity.</p><div class="actions"><button id="brief">Download evidence brief</button>'+button('#baseline','Open controlled comparison')+'</div>'));
 document.querySelector('#brief').onclick=()=>download('emergx-ideathon-brief.md','# EmergX Jaipur evidence brief\n\n'+findings.map(([t,d])=>'## '+t+'\n\n'+d).join('\n\n')+'\n\n## Evidence\n\n'+['RAJ','112','CAG-TN','MH-22','AP-QUAL'].map(id=>'- '+sourceById[id].url).join('\n')+'\n\nEngineering and simulation values are scenario assumptions.\n','text/markdown');
}
function corridorPage(){
 const params=new URLSearchParams(location.hash.split('?')[1]);
 const defaultId=corridorCases.some(c=>c.id===params.get('case'))?params.get('case'):'smart';
 main.innerHTML='<section class="tl-hero"><div><span class="tl-eyebrow">EmergX 2.0 · LifeLane</span><h1>Traffic Simulation Studio</h1><p>Compare how the same traffic and emergency evolve under conventional and EmergX coordination.</p></div><div class="tl-hero-mark"><strong>14</strong><span>corridor scenarios</span></div></section>'+
 '<section class="tl-setup"><div class="tl-setup-primary"><label class="field">Traffic case<select id="tl-case"></select></label><label class="field">Road layout<select id="tl-road"></select></label><label class="field">Surface<select id="tl-surface"></select></label></div><div class="tl-setup-summary"><div id="tl-policy"></div><div id="tl-road-spec"></div></div>'+
 '<div class="tl-presets"><strong>Traffic load</strong><button type="button" class="secondary" data-demand="360,240,0">Light</button><button type="button" class="secondary" data-demand="660,420,0">Typical</button><button type="button" class="secondary" data-demand="1320,990,25">Peak</button><button type="button" class="secondary" data-demand="2400,1620,55">Gridlock</button></div>'+
 '<details class="tl-settings"><summary>Fine-tune traffic, signals and access</summary><div id="tl-inputs"></div></details></section>'+
 '<section class="tl-theater"><div id="tl-kpis" class="bp-kpis"></div><div class="tl-controls"><button id="tl-play">Play traffic simulation</button><button id="tl-reset" class="secondary">Reset</button><label class="field tl-select">View<select id="tl-view"><option value="0">Junction A</option><option value="1">Junction B</option></select></label><label class="field tl-select">Playback<select id="tl-speed"><option value="5">5×</option><option value="15" selected>15×</option><option value="30">30×</option><option value="60">60×</option></select></label><button class="secondary" id="tl-zoom" aria-pressed="false">Zoom junction</button></div><div class="grid tl-runs" id="tl-runs"></div>'+
 '<div class="tl-scrub"><label for="tl-clock">Simulation clock</label><input id="tl-clock" type="range" min="0" max="600" step=".01" value="0"><output id="tl-elapsed" for="tl-clock"></output></div><div class="tl-jumps"><button class="secondary" id="tl-jump-entry">Jump to queue entry</button><button class="secondary" id="tl-jump-clear">Jump to clearance</button></div><div class="tl-bottom"><span class="tl-key"><i></i> Ambulance · animated vehicles represent modeled queue entries and releases</span><button class="secondary" id="tl-share">Copy this experiment link</button></div><p id="tl-share-note" class="tl-share-note" role="status"></p></section>'+
 segment('Queues, waits and release times',card('<div id="tl-metrics"></div><div id="tl-traces" class="grid tl-runs"></div>'))+
 segment('Stress test the result',card('<p>Vary both approach demands and the main-road green. Each cell compares paired runs at the same settings. Select a result to rerun it.</p><div id="tl-stress"></div><div class="tl-seeds"><button class="secondary" id="tl-seed-study">Test 16 vehicle mixes</button><div id="tl-seed-results" role="status"></div></div>'))+
 segment('Signal changes and incident events',card('<div id="tl-events"></div><button class="secondary" id="tl-export">Download run and vehicle records JSON</button>'))+
 segment('All 14 traffic cases',card('<button class="secondary" id="tl-export-all">Download all traffic runs JSON</button><div id="tl-case-list"></div>'));
 const get=id=>document.getElementById(id);
 const controlGroups=[
  ['Traffic streams',[
   ['demandMain','Main road (vehicles/hour)',0,5400,30,660],['demandCross','Cross road (vehicles/hour)',0,4200,30,420],
   ['bikeShare','Two-wheelers (%)',0,100,1,35],['truckShare','Trucks (% of non-bikes)',0,100,1,18],
   ['platooning','Arrival surge amplitude (%)',0,90,5,0],['obstruction','Kerb restriction (%)',0,70,1,0],
   ['seed','Vehicle mix seed',1,2147483647,1,112]]],
  ['Signal and clearance',[
   ['greenMain','Main green (s)',5,180,1,30],['greenCross','Cross green (s)',5,180,1,25],
   ['clearance','All-red clearance (s)',3,12,1,4],['minPhase','Minimum active phase (s)',5,40,1,12],
   ['serviceGap','Base discharge gap (s)',1,6,1,2],['lead','Priority request lead (s)',0,50,1,22],
   ['crossLimit','Cross queue guard (vehicles)',6,30,1,14],['yieldShare','Driver yielding participation (%)',0,100,5,50]]],
  ['Closures and patient access',[
   ['closureSeconds','Road or rail reopening (s)',15,600,1,240],['detourSecs','Extra detour approach (s)',0,240,1,28],
   ['walkMetres','Rendezvous walk (m)',5,600,5,120],['walkingSpeed','Crew walking speed (m/s)',.3,2,.1,1.2]]]
 ];
 const controls=controlGroups.flatMap(([,list])=>list);
 const choice=get('tl-case');
 choice.replaceChildren(...corridorCases.map(c=>new Option(c.name,c.id)));
 choice.value=defaultId;
 const selectProfile=(key,entries,value)=>{
  const node=get('tl-'+key);
  node.replaceChildren(...Object.entries(entries).map(([k,v])=>new Option(v.label,k)));
  node.value=Object.hasOwn(entries,value)?value:Object.keys(entries)[0];
 };
 selectProfile('road',roadProfiles,params.get('road')??(defaultId==='narrow'?'gully':'arterial'));
 selectProfile('surface',roadSurfaces,params.get('surface'));
 get('tl-inputs').innerHTML=controlGroups.map(([name,list])=>'<fieldset><legend>'+name+'</legend>'+list.map(([key,label,low,high,step,fallback])=>{
  const preset=key==='closureSeconds'&&defaultId==='rail'?220:fallback;
  const value=params.has(key)?Number(params.get(key)):preset;
  return '<label class="field">'+label+'<input id="tl-'+key+'" type="number" min="'+low+'" max="'+high+'" step="'+step+'" value="'+(Number.isFinite(value)?value:preset)+'"></label>';
 }).join('')+'</fieldset>').join('')+
 '<div class="tl-toggles"><label class="bp-check"><input id="tl-detour" type="checkbox"> Detour available</label><label class="bp-check"><input id="tl-manual" type="checkbox"> Force conventional fallback</label><button class="secondary" id="tl-defaults">Restore case defaults</button></div>';
 get('tl-detour').checked=params.get('detourAvailable')!=='false';
 get('tl-manual').checked=params.get('manual')==='true';
 let result,clock=0,frame=0,playing=false, scenes=[], lastStatus=-1, zoom=1;
 const seconds=n=>n===null?'Not cleared':n+' s';
 const difference=n=>n===null?'Unavailable':n===0?'No change':n>0?n+' s saved':-n+' s added';
 const trace=(leg,horizon,ceiling)=>{
  const x=t=>36+420*t/horizon;
  const y=n=>130-104*n/ceiling;
  const curves=[['main','#78b5ff'],['cross','#df93ff'],['mainReleased','#64e2b0'],['crossReleased','#ffc477']];
  const grid=[0,.5,1].map(t=>'<text x="'+x(t*horizon)+'" y="153" text-anchor="middle">'+Math.round(t*horizon)+' s</text>').join('');
  const levels=[0,Math.round(ceiling/2),ceiling].map(n=>'<path d="M36 '+y(n)+' H456" stroke="#40526a"/><text x="30" y="'+(y(n)+4)+'" text-anchor="end">'+n+'</text>').join('');
  return '<div class="tl-trace"><strong>'+html(leg.id)+'</strong><svg viewBox="0 0 475 164" role="img" aria-label="Vehicle queue and discharge counts over time">'+grid+levels+curves.map(([key,color])=>'<polyline fill="none" stroke="'+color+'" stroke-width="2" points="'+leg.frames.slice(0,horizon+1).map(f=>x(f.sec).toFixed(1)+','+y(f[key]).toFixed(1)).join(' ')+'"/>').join('')+'</svg></div>';
 };
 const phaseText=phase=>({'main':'Main road moving','cross':'Cross road moving','all-red':'All-red clearance','closed':'Passage closed'}[phase]);
 const read=()=>({...Object.fromEntries(controls.map(([key])=>[key,get('tl-'+key).valueAsNumber])),
  road:get('tl-road').value,surface:get('tl-surface').value,detourAvailable:get('tl-detour').checked,manual:get('tl-manual').checked,captureTraffic:true});
 const stamp=sec=>Math.floor(sec/60)+':'+String(Math.floor(sec%60)).padStart(2,'0');
 function visibleLeg(run){
  return run.legs[Number(get('tl-view').value)];
 }
 function mountScenes(){
  lastStatus=-1;
  const selected=[result.before,result.after].map(visibleLeg).filter(Boolean);
  get('tl-jump-entry').disabled=selected.length===0;
  get('tl-jump-clear').disabled=!selected.some(l=>l.unitPassed!==null);
  scenes=[result.before,result.after].map((run,i)=>{
   const panel=get('tl-run-'+i);
   const leg=visibleLeg(run);
   const canvas=panel.querySelector('canvas');
   const routeView=!run.legs.length||leg;
   canvas.hidden=!routeView;
   panel.querySelector('.tl-missing').hidden=!!routeView;
   panel.querySelector('.tl-road-counter').hidden=!routeView;
   const slot=panel.querySelector('.tl-signal-track');
   const phases=leg?.frames.filter((f,i)=>!i||f.phase!==leg.frames[i-1].phase)??[];
   slot.innerHTML=leg?phases.map((v,j)=>{
    const end=phases[j+1]?.sec??leg.frames.at(-1).sec;
    const limit=Number(get('tl-clock').max);
    if(end<=v.sec)return '';
    return '<span class="'+v.phase+'" style="left:'+100*v.sec/limit+'%;width:'+100*(end-v.sec)/limit+'%" title="'+html(phaseText(v.phase))+' · '+stamp(v.sec)+' to '+stamp(end)+'"></span>';
   }).join('')+'<i></i>':'';
   return routeView?createRoadScene(canvas,leg,run,result.parameters):()=>{};
  });
  draw();
 }
 function draw(){
  const t=Math.floor(clock);
  get('tl-clock').value=clock;
  for(const scene of scenes)scene(clock,zoom);
  if(lastStatus===t)return;
  lastStatus=t;
  get('tl-elapsed').textContent=stamp(t);
  for(const [i,run] of [result.before,result.after].entries()){
   const panel=get('tl-run-'+i), leg=visibleLeg(run);
   const known=run.events.filter(e=>e.sec<=t&&(!leg||[leg.id,'Route'].includes(e.junction))).at(-1);
   panel.querySelector('.tl-live-status').textContent=run.finish!==null&&t>=run.finish?'Endpoint reached at '+stamp(run.finish):known?.event??'Ambulance en route';
   const status=panel.querySelector('.tl-road-counter');
   if(leg){
    const f=leg.frames[Math.min(t,leg.frames.length-1)];
    status.innerHTML='<span class="tl-phase '+f.phase+'">'+html(phaseText(f.phase))+'</span><span>Main <strong>'+f.main+'</strong> queued / '+f.mainReleased+' released</span><span>Cross <strong>'+f.cross+'</strong> queued / '+f.crossReleased+' released</span>';
    panel.querySelector('.tl-signal-track i').style.left=100*t/Number(get('tl-clock').max)+'%';
   }else if(!run.legs.length){
    status.textContent=t<run.drive?'Vehicle approaches rendezvous':t<run.finish?'Crew walking to patient':'Crew at patient';
   }
  }
 }
 const thin=()=>({...result.parameters,captureTraffic:false});
 function stressTable(){
  const p=thin();
  return table(['Traffic demand','Shorter main green','Selected green','Longer main green'],[.6,1,1.6].map(factor=>[
   (factor*100)+'% · '+Math.min(5400,Math.round(p.demandMain*factor))+' / '+Math.min(4200,Math.round(p.demandCross*factor))+' veh/h',
   ...[.7,1,1.3].map(green=>{
    const demandMain=Math.min(5400,Math.round(p.demandMain*factor)),demandCross=Math.min(4200,Math.round(p.demandCross*factor)),greenMain=Math.min(180,Math.max(5,Math.round(p.greenMain*green)));
    const x=runCorridor(choice.value,{...p,demandMain,demandCross,greenMain});
    return '<button class="secondary tl-cell" data-stress="'+[demandMain,demandCross,greenMain].join(',')+'"><strong>'+difference(x.saved)+'</strong><small>'+greenMain+' s green · '+seconds(x.before.finish)+' / '+seconds(x.after.finish)+'</small></button>';
   })]));
 }
 function pause(){playing=false;cancelAnimationFrame(frame);get('tl-play').textContent='Play traffic simulation';}
 function reset(){pause();clock=0;draw();}
 function render(){
  pause();result=runCorridor(choice.value,read());clock=0;
  for(const [key] of controls)get('tl-'+key).value=result.parameters[key];
  const {before,after,scenario,saved}=result;
  get('tl-policy').textContent=scenario.description;
  const road=roadProfiles[result.parameters.road];
  get('tl-road-spec').textContent=road.lanes+' lane'+(road.lanes===1?'':'s')+' per main-road direction · '+road.width+' m per lane · '+road.speed+' km/h assumed dry free-flow';
  get('tl-clock').max=Math.max(300,...[before,after].flatMap(r=>[r.finish??720,...r.legs.map(x=>x.frames.at(-1).sec)]));
  const displayElapsed=n=>n===null?'Not cleared':stamp(n);
  get('tl-kpis').innerHTML=[['Conventional',displayElapsed(before.finish)],['EmergX',displayElapsed(after.finish)],['Time difference',difference(saved)]].map(([label,v])=>'<div><div class="metric">'+v+'</div><span class="meta">'+label+'</span></div>').join('');
  get('tl-runs').innerHTML=[before,after].map((r,i)=>'<section class="tl-monitor" id="tl-run-'+i+'"><header><h3>'+r.mode+'</h3><span>'+html(r.route)+'</span></header><p class="tl-live-status"></p><canvas role="img" aria-label="'+r.mode+' animation of the selected junction or rendezvous route"></canvas><p class="tl-missing" hidden>This route has no second modeled junction.</p><div class="tl-signal-track"></div><div class="tl-road-counter"></div></section>').join('');
  get('tl-view').options[1].disabled=before.legs.length<2&&after.legs.length<2;
  if(get('tl-view').options[1].disabled)get('tl-view').value='0';
  const timingRows=[before,after].flatMap(r=>r.legs.map(l=>[r.mode+' · '+l.id,seconds(l.ambulanceAt),seconds(l.unitPassed),seconds(l.wait),format(l.mainAhead,0),
    l.secondAt===null?'—':l.secondPassed===null?'Not cleared':seconds(l.secondPassed-l.secondAt),
    format(l.max.main,0)+' / '+format(l.max.cross,0),l.peakMetres.main+' / '+l.peakMetres.cross+' m',format(l.release300.main,0)+' / '+format(l.release300.cross,0)]));
  const horizon=300;
  const ceiling=Math.max(10,...[before,after].flatMap(r=>r.legs.map(l=>Math.max(...l.frames.slice(0,horizon+1).map(f=>Math.max(f.main,f.cross,f.mainReleased,f.crossReleased))))));
  get('tl-traces').innerHTML='<div class="tl-legend"><span>Main queue</span><span>Cross queue</span><span>Main releases</span><span>Cross releases</span></div>'+
   [before,after].map(r=>'<div><h3>'+r.mode+' · first 300 s</h3>'+r.legs.map(l=>trace(l,horizon,ceiling)).join('')+(r.legs.length?'':'<p>No junction on this modeled crew route.</p>')+'</div>').join('');
  const totals=table(['Run','Driving','Junction waits','Stopped','Crew walking','Endpoint'],[before,after].map(r=>[r.mode,seconds(r.drive),seconds(r.wait),seconds(r.stop),seconds(r.walk),seconds(r.finish)]));
  get('tl-metrics').innerHTML=totals+table(['Run / junction','Ambulance enters','Ambulance clears','Main ambulance wait','Vehicles ahead at entry','Cross ambulance wait','Peak civilian queue (main / cross)','Peak estimated queue length (main / cross)','Released before 300 s (main / cross)'],timingRows)+
   '<p class="meta">Endpoint: '+html(before.endpoint)+'. Cross-street queue exposure during the first 300 s at each modeled junction: '+format(before.crossWait300,0)+' vs '+format(after.crossWait300,0)+' vehicle-seconds. Detours and rendezvous can change which junctions are included. Model geometry and vehicle classes are assumptions. Displayed lane allocation is schematic.</p>';
  const movementEvents=r=>r.events.concat(r.legs.flatMap(l=>l.phaseLog.map(e=>({sec:e.sec,junction:l.id,event:'Signal phase',detail:phaseText(e.phase)})))).sort((a,b)=>a.sec-b.sec);
  get('tl-events').innerHTML='<div class="grid">'+[before,after].map(r=>'<details '+(r===after?'open':'')+'><summary>'+r.mode+' event log</summary>'+table(['Clock','Location','Event','Details'],movementEvents(r).map(e=>[seconds(e.sec),html(e.junction),html(e.event),html(e.detail)]))+'</details>').join('')+'</div>';
  get('tl-case-list').innerHTML=table(['Scenario','Conventional','EmergX','Difference'],corridorCases.map(c=>{
   const a=c===scenario?result:runCorridor(c.id,{...thin(),road:c.id==='narrow'?'gully':thin().road,closureSeconds:undefined});
   return ['<button type="button" class="secondary" data-case="'+c.id+'">'+html(c.name)+'</button>',seconds(a.before.finish),seconds(a.after.finish),a.saved===null?'—':difference(a.saved)];
  }));
  get('tl-stress').innerHTML=stressTable();
  get('tl-seed-results').replaceChildren();
  mountScenes();
 }
 function setCaseDefaults(full=false){
  get('tl-road').value=choice.value==='narrow'?'gully':'arterial';
  get('tl-closureSeconds').value=choice.value==='rail'?220:240;
  if(full){
   for(const [key,,,,fallback] of controls)if(key!=='closureSeconds')get('tl-'+key).value=fallback;
   get('tl-surface').value='dry';
   get('tl-detour').checked=true;
   get('tl-manual').checked=false;
  }
  render();
 }
 function useValues(keys,values){
  keys.forEach((key,i)=>{get('tl-'+key).value=values[i];});
  render();
 }
 get('tl-case-list').onclick=e=>{if(e.target.dataset.case){choice.value=e.target.dataset.case;setCaseDefaults();choice.focus();}};
 get('tl-seed-study').onclick=()=>{
  const study=corridorSeedStudy(choice.value,thin());
  const fmt=n=>n===null?'—':n+' s';
  get('tl-seed-results').innerHTML='<p><strong>'+study.improved+' faster · '+study.tied+' unchanged · '+study.slower+' slower</strong> · '+(study.pairs.length-study.completed)+' incomplete pair(s)</p>'+
   '<p>Time saved across complete pairs · P10 '+fmt(study.p10)+' · median '+fmt(study.median)+' · P90 '+fmt(study.p90)+'</p>'+
   '<p class="meta">This varies vehicle mix only. The spread is model sensitivity to the seed and vehicle sequence.</p>'+
   '<details><summary>Inspect the 16 paired runs</summary>'+table(['Seed','Conventional','EmergX','Difference'],study.pairs.map(r=>[r.seed,seconds(r.before),seconds(r.after),difference(r.saved)]))+'</details>'+
   '<button class="secondary" id="tl-seed-export">Download seed study CSV</button>';
  get('tl-seed-export').onclick=()=>download('emergx-'+choice.value+'-seed-study.csv','seed,conventional_sec,emergx_sec,saved_sec\n'+study.pairs.map(r=>[r.seed,r.before,r.after,r.saved].join(',')).join('\n'),'text/csv');
 };
 get('tl-stress').onclick=e=>{
  const item=e.target.closest('button[data-stress]');
  if(item)useValues(['demandMain','demandCross','greenMain'],item.dataset.stress.split(','));
 };
 main.querySelector('.tl-presets').onclick=e=>{if(e.target.dataset.demand)useValues(['demandMain','demandCross','platooning'],e.target.dataset.demand.split(','));};
 get('tl-play').onclick=()=>{
  if(playing){pause();return;}
  const limit=Number(get('tl-clock').max);
  if(clock>=limit)clock=0;
  playing=true;get('tl-play').textContent='Pause';let last=performance.now();
  const tick=t=>{
   if(!playing||!get('tl-runs'))return;
   clock=Math.min(limit,clock+Math.min(t-last,100)*Number(get('tl-speed').value)/1000);
   last=t;draw();
   if(clock<limit)frame=requestAnimationFrame(tick);else pause();
  };frame=requestAnimationFrame(tick);
 };
 get('tl-clock').oninput=e=>{pause();clock=Number(e.target.value);draw();};
 get('tl-reset').onclick=reset;
 choice.onchange=()=>setCaseDefaults();
 get('tl-defaults').onclick=()=>setCaseDefaults(true);
 get('tl-view').onchange=mountScenes;
 get('tl-zoom').onclick=()=>{
  zoom=zoom===1?1.4:1;
  get('tl-zoom').setAttribute('aria-pressed',String(zoom>1));
  get('tl-zoom').textContent=zoom>1?'Show full junction':'Zoom junction';
  draw();
 };
 function jumpTo(key){
  const times=[result.before,result.after].flatMap(r=>{
   const t=visibleLeg(r)?.[key];
   return Number.isFinite(t)?[t]:[];
  });
  if(times.length){pause();clock=Math.min(...times);draw();}
 }
 get('tl-jump-entry').onclick=()=>jumpTo('ambulanceAt');
 get('tl-jump-clear').onclick=()=>jumpTo('unitPassed');
 for(const [key] of controls)get('tl-'+key).onchange=render;
 for(const key of ['road','surface','detour','manual'])get('tl-'+key).onchange=render;
 get('tl-export-all').onclick=()=>download('emergx-all-traffic-runs.json',JSON.stringify(corridorCases.map(c=>c===result.scenario?runCorridor(c.id,thin()):runCorridor(c.id,{...thin(),road:c.id==='narrow'?'gully':thin().road,closureSeconds:undefined})),null,2),'application/json');
 get('tl-export').onclick=()=>download('emergx-traffic-'+choice.value+'.json',JSON.stringify(result,null,2),'application/json');
 get('tl-share').onclick=async()=>{
  const query=new URLSearchParams({case:choice.value,...thin()});
  query.delete('captureTraffic');
  const url=new URL(location.href);
  url.hash='corridor?'+query;
  try{await navigator.clipboard.writeText(url.href);get('tl-share-note').textContent='Experiment link copied.';}
  catch{get('tl-share-note').replaceChildren(Object.assign(document.createElement('a'),{href:url.href,textContent:'Open the experiment link'}));}
 };
 render();
}

function blueprintPage(){
 const search=new URLSearchParams(location.hash.split('?')[1]);
 const requested=blueprintCases.find(c=>c.id===search.get('case'))??blueprintCases.find(c=>c.flag==='eta');
 const caseGroups=[...new Set(blueprintCases.map(c=>c.group))];
 const entityDescriptions=Object.entries(blueprintEntities);
 const observations=Object.entries(blueprintSources);
 main.innerHTML='<section class="hero research-hero blueprint-hero"><div class="eyebrow">EmergX 2.0 · Operations prototype</div><h1>Every minute has a reason.</h1><p>Follow an emergency from first report to clinical handover. Change the conditions, compare both approaches and inspect the records behind every number.</p><div class="hero-stats"><div><strong>'+blueprintCases.length+'</strong><span>Failure and workflow drills</span></div><div><strong>'+blueprintStages.length+'</strong><span>Timed journey stages</span></div><div><strong>'+entityDescriptions.length+'</strong><span>Inspectable entity types</span></div></div></section>'+
 '<section class="card section playback-card"><div class="sectionhead"><h2>Watch the response</h2>'+badge('Simulation · compressed time',true)+'</div><p id="bp-live-explanation"></p><div id="bp-live-lanes"></div><div class="playback-controls"><button type="button" id="bp-play">Play simulation</button><button type="button" class="secondary" id="bp-restart">Reset playback</button><label for="bp-clock-input">Simulation time</label><input type="range" id="bp-clock-input" min="0" max="60" value="0" step=".1"><output id="bp-clock-display" for="bp-clock-input"></output></div><p class="meta">Traffic and response times are scenario assumptions. Choose a different drill below.</p><div class="actions">'+button('#corridor','Open the detailed Traffic Lab')+'</div></section>'+
 '<div class="grid blueprint-layout section"><section class="card"><h2>Choose a drill</h2><label class="field">Module<select id="bp-group">'+options(caseGroups,requested.group)+'</select></label><label class="field">Scenario<select id="bp-case"></select></label><div id="bp-case-note"></div>'+
 '<div class="section"><h3>Shared conditions</h3><p class="meta">Applied to both runs</p><label class="field">Road travel multiplier <output id="bp-traffic-out"></output><input id="bp-traffic" type="range" min=".5" max="2" value="1" step=".1"></label>'+
 '<label class="field">Additional patient access (minutes)<input id="bp-access" type="number" min="0" max="180" value="0" step="1"></label><label class="field">Additional handover (minutes)<input id="bp-handover" type="number" min="0" max="180" value="0" step="1"></label>'+
 '<label class="bp-check"><input type="checkbox" id="bp-manual"> Force manual fallback</label></div></section>'+
 '<div id="bp-comparison" aria-live="polite"></div></div>'+
 segment('Compare every drill',card('<details><summary>Browse all 63 paired runs</summary><div id="bp-all-cases"></div></details>'))+
 segment('Input sensitivity',card('<div id="bp-sensitivity"></div>'))+
 segment('Command center',card('<div id="bp-map"></div><div id="bp-decisions"></div>'))+
 segment('Readiness score',card('<div class="bp-readiness"><div><div class="metric" id="bp-score"></div><p>Information readiness</p><p class="meta">Illustrative weights. The score does not change dispatch, patient priority or the simulation clock.</p><button type="button" class="secondary" id="bp-reset">Reset readiness inputs</button></div><div id="bp-ers-inputs"></div></div>'))+
 segment('Inspect every entity',card('<div class="toolbar"><label class="field">Run<select id="bp-run"><option>EmergX</option><option>Baseline</option></select></label><label class="field">Entity<select id="bp-entity">'+options(entityDescriptions.map(([name])=>name),'Mission')+'</select></label><button type="button" class="secondary" id="bp-download">Download paired run JSON</button><button type="button" class="secondary" id="bp-download-all">Download all drills JSON</button></div><div id="bp-entity-output"></div>'))+
 segment('Where the evidence fits', '<div class="grid">'+observations.map(([,x])=>card('<h3>'+html(x.title)+'</h3><p>'+html(x.note)+'</p><a href="'+x.url+'">Open source</a>')).join('')+'</div>')+
 segment('Pilot measurement plan',card(table(['Stage','Measure','Compare against'],[
 ['Report and dispatch','Call receipt, duplicate review, assignment and crew acknowledgement','Matched incidents under existing operator workflow'],
 ['Road and patient access','Vehicle arrival, crew-to-patient contact, loading and verified stop time','Comparable route, time of day, weather and injury severity'],
 ['Receiving facility','Acknowledgement, arrival and completed handover','Reported capacity, referral pathway and hospital workload'],
 ['Safety and recovery','Wrong merges, declined priority requests, failed handoffs and fallback completion','Manual workflows and authorized service rules']
 ])));
 const get=id=>document.getElementById(id);
 const groupSelect=get('bp-group'),caseSelect=get('bp-case');
 let playback=0, animation=0, running=false;
 function pause(){
  running=false;
  cancelAnimationFrame(animation);
  get('bp-play').textContent='Play simulation';
 }
 function drawPlayback(){
  const clock=get('bp-clock-input');
  clock.value=playback;
  get('bp-clock-display').textContent=format(playback,1)+' simulated min';
  for(const run of [paired.before,paired.after]){
   const lane=get(run===paired.before?'bp-live-before':'bp-live-after');
   const t=Math.min(playback,run.totalMin);
   const event=run.events.find(e=>t<e.endMin);
   const travel=(i)=>{const e=run.events[i];return e.durationMin?Math.max(0,Math.min(1,(t-e.startMin)/e.durationMin)):Number(t>=e.endMin);};
   const progress=travel(3)*50+travel(6)*50;
   lane.querySelector('.live-truck').style.left=progress+'%';
   lane.querySelector('.live-status').textContent=(event?.stage??'Handover complete')+' · '+format(t,1)+' min';
  }
 }
 function resetPlayback(){
  pause();playback=0;drawPlayback();
 }
 get('bp-play').onclick=()=>{
  if(running){pause();return;}
  const finish=Math.max(paired.before.totalMin,paired.after.totalMin);
  if(playback>=finish)playback=0;
  let last=performance.now();
  running=true;
  get('bp-play').textContent='Pause';
  const tick=now=>{
   if(!running||!get('bp-live-lanes'))return;
   playback=Math.min(finish,playback+(now-last)*.005);
   last=now;drawPlayback();
   if(playback<finish)animation=requestAnimationFrame(tick);
   else pause();
  };
  animation=requestAnimationFrame(tick);
 };
 get('bp-restart').onclick=resetPlayback;
 get('bp-clock-input').oninput=e=>{pause();playback=Number(e.target.value);drawPlayback();};
 let paired;
 const setCaseLink=c=>'<a href="#blueprint?case='+c.id+'">'+html(c.name)+'</a>';
 get('bp-all-cases').innerHTML=table(['Module','Case','Affected stage','Conventional','EmergX','Time saved'],blueprintCases.map(c=>{
  const r=runBlueprint(c);
  return [html(c.group),setCaseLink(c),html(blueprintStages[c.stage]),format(r.before.totalMin,2)+' min',format(r.after.totalMin,2)+' min',format(r.savedMin,2)+' min'];
 }));
 function setCase(id){
  const choices=blueprintCases.filter(c=>c.group===groupSelect.value);
  caseSelect.replaceChildren(...choices.map(c=>new Option(c.name,c.id)));
  caseSelect.value=choices.some(c=>c.id===id)?id:choices[0].id;
 }
 function showEntity(){
  const key=get('bp-entity').value;
  const run=get('bp-run').value==='Baseline'?paired.before:paired.after;
  const records=run.entities[key];
  const fields=[...new Set(records.flatMap(x=>Object.keys(x)))];
  get('bp-entity-output').innerHTML='<p>'+html(blueprintEntities[key])+'</p><p class="meta">'+html(run.mode)+' · '+records.length+' synthetic record(s) · all times relative to the first reported call.</p>'+
    table(fields,records.map(row=>fields.map(field=>html(row[field]??'—'))));
 }
 const displayMin=value=>format(value,2)+' min';
 function render(){
  const scenario=blueprintCases.find(c=>c.id===caseSelect.value);
  const traffic=Number(get('bp-traffic').value);
  const inputLimit=id=>Math.min(180,Math.max(0,Number(get(id).value)||0));
  get('bp-traffic-out').textContent=traffic.toFixed(1)+'×';
  paired=runBlueprint(scenario,{traffic,access:inputLimit('bp-access'),handover:inputLimit('bp-handover'),manual:get('bp-manual').checked});
  const {before,after,savedMin}=paired, reference=blueprintSources[scenario.source];
  const corridor=lifeLaneForDrill(scenario);
  get('bp-case-note').innerHTML='<div class="line"><strong>'+html(scenario.solution)+'</strong><p class="meta">'+html(scenario.fallback)+'</p><a href="'+reference.url+'">Related evidence</a></div>'+(corridor?button('#corridor?case='+corridor,'Run this traffic case'):'');
  get('bp-live-explanation').textContent=scenario.solution+(before.unit!==after.unit?' The baseline sends unit '+before.unit+'; EmergX sends unit '+after.unit+'.':'');
  get('bp-live-lanes').innerHTML=[['bp-live-before','Existing workflow',before],['bp-live-after','EmergX',after]].map(([id,label,run])=>
   '<div class="live-lane" id="'+id+'"><div class="sectionhead"><strong>'+label+' · Unit '+html(run.unit)+'</strong><strong>'+displayMin(run.totalMin)+' to handover</strong></div><div class="live-path"><span class="live-truck" aria-hidden="true">🚑</span></div><div class="live-labels"><span>Base</span><span>Scene</span><span>Hospital</span></div><p class="meta live-status"></p></div>').join('');
  get('bp-clock-input').max=Math.max(before.totalMin,after.totalMin);
  resetPlayback();
  const comparisonName=savedMin>0?'Modeled minutes saved':savedMin<0?'Modeled minutes added':'No modeled difference';
  const chartMax=Math.max(1,...before.events.concat(after.events).map(e=>e.durationMin));
  get('bp-comparison').innerHTML=card('<div class="sectionhead"><h2>Before and after</h2>'+badge('Synthetic scenario',true)+'</div><div class="bp-kpis">'+
   [['Conventional workflow',before.totalMin],['EmergX workflow',after.totalMin],[comparisonName,Math.abs(savedMin)]].map(([name,value])=>'<div><div class="metric">'+displayMin(value)+'</div><span class="meta">'+name+'</span></div>').join('')+'</div>'+
   '<p class="meta">Call-to-handover model · identical scenario and shared inputs in both runs. The conventional workflow is a reference policy, not a description of every ambulance service.</p>'+
   table(['Stage','Baseline','EmergX','Difference'],before.events.map((e,i)=>{const a=after.events[i];const d=e.durationMin-a.durationMin;
    return [e.changed?'<strong>'+html(e.stage)+'</strong>':html(e.stage),
     '<span class="bp-clock">'+displayMin(e.durationMin)+'</span><div class="bp-bar" style="--size:'+e.durationMin/chartMax*100+'%"></div>',
     '<span class="bp-clock">'+displayMin(a.durationMin)+'</span><div class="bp-bar bp-assisted" style="--size:'+a.durationMin/chartMax*100+'%"></div>',
     (d>0?'+':'')+format(d,2)+' min'];}))+
    '<p class="meta">Positive difference means less time in the EmergX run. Open AuditLog for exact stage start and end times.</p>');
  const stressInputs=[
   ['Selected inputs',paired.inputs],
   ['Slower roads',{...paired.inputs,traffic:Math.min(2,traffic+.3)}],
   ['Five extra access minutes',{...paired.inputs,access:paired.inputs.access+5}],
   ['EmergX uses manual fallback',{...paired.inputs,manual:true}]
  ];
  get('bp-sensitivity').innerHTML=table(['Assumption','Baseline','EmergX','Minutes saved'],stressInputs.map(([label,inputs])=>{
   const run=runBlueprint(scenario,inputs);
   return [label,displayMin(run.before.totalMin),displayMin(run.after.totalMin),format(run.savedMin,2)];
  }))+'<p class="meta">Sensitivity checks vary declared assumptions. Shared added delays can increase the total without changing the saving. These rows are modeled scenarios.</p>';
  get('bp-map').innerHTML='<div class="bp-map" role="img" aria-label="Schematic route from ambulance unit '+after.unit+' through the incident to hospital '+after.hospital+'"><div class="bp-marker"><i>✚</i><strong>Unit '+after.unit+'</strong><small>Assigned</small></div><span class="bp-route-line"></span><div class="bp-marker incident"><i>●</i><strong>Incident</strong><small>'+displayMin(after.sceneArrivalMin)+' to scene</small></div><span class="bp-route-line"></span><div class="bp-marker hospital"><i>H</i><strong>Hospital '+after.hospital+'</strong><small>'+displayMin(after.hospitalArrivalMin)+' to arrival</small></div></div>';
  get('bp-decisions').innerHTML=table(['Decision','Baseline','EmergX'],[['Eligible unit selected',before.unit,after.unit],['Destination',before.hospital,after.hospital],['Route',before.route,after.route],['Conceptual traffic request',before.priority,after.priority]])+'<p class="meta">Schematic coordinates and fictional IDs. Requests are model states; the prototype has no connection to traffic controllers or emergency services.</p>';
  showEntity();
 }
 setCase(requested.id);
 groupSelect.onchange=()=>{setCase('');render();};
 caseSelect.onchange=render;
 for(const id of ['bp-traffic','bp-access','bp-handover','bp-manual'])get(id).oninput=render;
 get('bp-run').onchange=showEntity;
 get('bp-entity').onchange=showEntity;
 get('bp-download').onclick=()=>download('emergx-'+paired.scenarioId.toLowerCase()+'.json',JSON.stringify(paired,null,2),'application/json');
 get('bp-download-all').onclick=()=>download('emergx-all-default-drills.json',JSON.stringify(blueprintCases.map(scenario=>({scenario,run:runBlueprint(scenario)})),null,2),'application/json');
 const scores=[['Incident verification',25,90],['Resource confirmation',25,80],['Route information',15,75],['Hospital readiness',25,85],['Data freshness',10,80]];
 get('bp-ers-inputs').innerHTML=scores.map(([name,weight,value],i)=>'<label class="field">'+name+' ('+weight+'%) <output id="ers-out-'+i+'"></output><input id="ers-'+i+'" type="range" min="0" max="100" value="'+value+'"></label>').join('');
 function readScore(){
  const values=scores.map((_,i)=>{const n=Number(get('ers-'+i).value);get('ers-out-'+i).textContent=n;return n;});
  const score=blueprintReadiness(values);
  get('bp-score').textContent=score+'/100';
  get('bp-score').nextElementSibling.textContent=score>=80?'High information readiness':score>=50?'Partial information readiness':'Low information readiness';
 }
 for(let i=0;i<scores.length;i++)get('ers-'+i).oninput=readScore;
 get('bp-reset').onclick=()=>{scores.forEach((item,i)=>get('ers-'+i).value=item[2]);readScore();};
 readScore();render();
}

const pages={corridor:corridorPage,overview:blueprintPage,research:overview,blueprint:blueprintPage,states:stateEvidencePage,data:()=>dataExplorer(),traffic:()=>dataExplorer('traffic'),problems:()=>dataExplorer('problems'),performance:systemPerformancePage,atlas,systems:systemsPage,categories:categoriesPage,cases:caseLibrary,delays:delayPage,journey:journeyPage,access:accessPage,ambulances:()=>opsPage(false),hospitals:()=>opsPage(true),simulation:()=>simulationPage(false),baseline:()=>simulationPage(true),findings:findingsPage,gaps:gapPage,compare:comparePage,sources:sourceLibrary,quality:qualityPage,field:fieldPage,strategy};
const primaryNav=['overview','corridor','research','states','data','traffic','problems','performance','cases','findings','sources'];
const allLinks=groups.flatMap(([,links])=>links);
const navItem=([key,label,icon])=>'<a class="navlink" href="#'+key+'"><span aria-hidden="true">'+icon+'</span>'+label+'</a>';
nav.innerHTML='<a class="navlink" href="twin/" style="background:#0e7490;color:#fff;font-weight:700"><span aria-hidden="true">✚</span>EmergX Twin (live simulation)</a>'+primaryNav.map(key=>navItem(allLinks.find(link=>link[0]===key))).join('')+
 '<details id="more-tools"><summary>More research tools</summary>'+groups.map(([group,links])=>'<div class="navgroup">'+group+'</div>'+links.filter(([key])=>!primaryNav.includes(key)).map(navItem).join('')).join('')+'</details>';

function route(){
 const id=location.hash.slice(1).split('?')[0], key=Object.hasOwn(pages,id)?id:'overview';
 if(key!=='overview'&&!primaryNav.includes(key))document.querySelector('#more-tools').open=true;
 nav.querySelectorAll('a').forEach(a=>a.hash==='#'+(key==='blueprint'?'overview':key)?a.setAttribute('aria-current','page'):a.removeAttribute('aria-current'));
 document.querySelector('#crumb').textContent=groups.flatMap(([,links])=>links).find(([name])=>name===key)[1];
 document.querySelector('#sidebar').classList.remove('open');
 menu.setAttribute('aria-expanded','false');
 main.classList.remove('route-enter');
 pages[key]();
 requestAnimationFrame(()=>main.classList.add('route-enter'));
 window.scrollTo(0,0);
}
window.addEventListener('hashchange',()=>{route();main.focus();});
menu.onclick=()=>menu.setAttribute('aria-expanded',String(document.querySelector('#sidebar').classList.toggle('open')));
route();
