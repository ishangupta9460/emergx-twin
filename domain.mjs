export const journeyGroups = [
['Detection and reporting','Witness or patient','Incident cues, symptoms and callback','Emergency request','Voice, app, bystander',[ 'Incident occurs','Incident detected','Emergency recognized','Assistance requested']],
['Intake and assignment','ERC call taker and dispatch operator','Request, landmarks and acuity','Prioritized assignment','CAD, phone or radio',['Call connects','Caller information collected','Patient location confirmed','Emergency prioritized','Appropriate resource identified','Ambulance assigned','Assignment acknowledged']],
['Response and physical access','Ambulance crew, rescue and scene partners','Assignment, coordinates and route','Physical patient contact','Mobile terminal, GPS, voice or radio',['Ambulance departs','Vehicle reaches accessible point','Crew leaves vehicle','Crew reaches patient']],
['Assessment and extraction','EMT, driver and rescue crew','Scene safety, patient status and extraction needs','Patient loaded for transport','Clinical record, radio and equipment',['Initial assessment begins','Stabilization and interventions','Extraction or movement preparation','Patient reaches ambulance','Patient loaded']],
['Destination and transport','Crew, dispatcher and receiving facility','Capability, travel and readiness','Arrival and unloading','Voice, radio and local referral system',['Destination identified','Hospital notified','Hospital acknowledges readiness','Ambulance departs scene','Ambulance reaches hospital','Patient unloaded']],
['Hospital and referral','Receiving clinical team and transfer coordinator','Handover and receiving capacity','Treatment or referral','Clinical handover, ePCR or paper',['Handover begins','Receiving team assumes responsibility','Triage completed','Diagnostics begin','Definitive treatment begins','Additional referral initiated']],
['Turnaround','Crew and fleet dispatch','Documentation, cleaning and stock status','Unit available','Fleet status, roster and ePCR',['Ambulance documentation completed','Ambulance prepared for reuse','Available for next assignment']]
];
let i=0;
export const journey=journeyGroups.flatMap(([phase,actor,input,output,technology,names])=>names.map(name=>({id:'T'+String(i++).padStart(2,'0'),name,phase,actor,input,output,technology})));
export const branches=[
['Ambulance unavailable','T08','Hold, escalate or request an alternative resource under local policy. Record queue entry and disposition.'],
['Incorrect location','T06','Recontact caller and verify landmarks or a rendezvous point. Retain previous location updates.'],
['Caller disconnects','T04','Attempt callback under local policy and record whether contact is restored.'],
['Duplicate reports','T05','Link suspected duplicates and preserve the original calls.'],
['Patient inaccessible','T12','Record vehicle stop, responder contact and return route separately.'],
['Rescue needed','T13','Request a suitable rescue agency and log its arrival independently.'],
['Multiple casualties','T07','Assess resource demand and preserve separate patient and incident records.'],
['Private transport','T07','Record private departure and known receiving facility where available.'],
['Patient refuses transport','T19','Document disposition under local clinical and consent procedures.'],
['Hospital unavailable','T22','Confirm alternate destination using local coordination procedures.'],
['Destination changed','T20','Record decision time, reason and both facility identifiers.'],
['Inter-hospital referral','T31','Track a linked journey, receiving acceptance and departure.'],
['Emergency cancelled','T09','Record cancellation source, time and unit release.'],
['Patient not found','T14','Document search and disposition with local command.']
];
export const categories={
Trauma:'Motorcycle crash|Car crash|Commercial vehicle crash|Pedestrian injury|Bicycle crash|Highway collision|Multiple-vehicle collision|Vehicle entrapment|Fall from height|Staircase fall|Workplace injury|Construction injury|Crush injury|Head injury|Spinal injury|Severe bleeding|Burns|Electrical injury|Drowning',
Medical:'Heart attack|Cardiac arrest|Stroke|Respiratory distress|Asthma|Seizure|Unconsciousness|Diabetic emergency|Sepsis|Poisoning|Snakebite|Anaphylaxis|Acute abdomen|Heatstroke|Hypothermia',
'Maternal and paediatric':'Pregnancy complication|Emergency delivery|Obstetric haemorrhage|Neonatal emergency|Paediatric critical care|Maternal referral',
Special:'Fire|Building collapse|Flood|Natural disaster|Industrial disaster|Mass casualty|Public event|Critical care transfer|Specialized rescue|Mobility limitations'
};
export const locations='Metropolitan|Tier-1 city|Tier-2 city|Tier-3 city|Semi-urban|Rural village|Tribal settlement|Mountainous|National highway|State highway|Expressway|Major urban road|Residential street|Narrow gully|Informal settlement|High-rise|Industrial site|Construction site|Railway station|Underground or confined|Flood-prone|Forest or difficult terrain|Crowded market|Mass gathering'.split('|');
export const dimensions='Severity|Urbanization|Physical access|Road width|Traffic|Weather|Time of day|Weekday or weekend|Population density|Transport method|Ambulance type|Distance to patient|Distance to hospital|Hospital capability|Casualty count|Rescue needs|Responding agencies|Referral needs|Outcome'.split('|');
export const systems=[
['ERSS / 112','National','Official Service','State/UT ERC intakes distress requests and coordinates police, fire and health response.','112'],
['108 ambulance','State programmes','Published operations','Emergency call intake and fleet allocation. Contracts and routing vary by state.','NHM'],
['102 transport','State programmes','Official service','Patient transport, notably maternal and child services where provided.','NHM'],
['Rajasthan IAP / 104','Rajasthan','Official programme review','Unified command centre for Rajasthan programme services. Check ambulance/ERSS transfers locally.','RAJ'],
['NHAI / 1033','National highways','Official service','Highway helpline and incident support. Confirm corridor assets and coordination.','1033'],
['Motorcycle feeder','Andhra Pradesh','Tender and qualitative field study','Remote feeder and conventional ambulance linkage. Local reach and speed require measurement.','AP-QUAL'],
['PHC / CHC / district facilities','Tamil Nadu audit','Audited referral evidence','Upward transfers can occur when doctors, specialists or facilities are unavailable.','CAG-TN'],
['STEMI hub and spoke','Goa','Published implementation study','Existing disease-specific referral and treatment coordination.','STEMI-GA'],
['EMRI dispatch','Multiple states','Provider description','Operator workflow and strategic ambulance placement described by provider.','EMRI'],
['NAS standards','National','Government guidance','Programme guidelines define intended procedures. Local conformance requires audit.','NAS']
];
export const gaps=[
['G01','Physical arrival versus patient contact','Accessibility','T12–T14','Unmeasured locally','High if access is difficult','Field observation feasible','Unknown','MH-22','Separately timestamp vehicle stop and actual patient contact. Add route distances and stratify by site.','Ambulance crews and dispatch','Capture T12/T14 before testing any route intervention.'],
['G02','Erroneous timestamps and odometer readings','Data quality','T11–T12','Direct audit examples','Measurement and oversight','Data-sharing dependency','Unknown','CAG-TN','Retain raw values, clock metadata and exceptions. Independently validate event capture.','State operator and audit team','Review flagged records alongside GPS and crew logs.'],
['G03','Transfers for unavailable facility or specialist','Hospital readiness','T20–T22 / T31','Administrative audit','Potential repeat transport','Institutional integration','Audit counts available','CAG-TN','Track staffed capability and acknowledgment times. Validate reasons and endpoint.','Hospital leadership and NHM','Measure mismatch frequency and destination changes.'],
['G04','Recognition-to-care delay in myocardial infarction','Detection','T00–T24','Single hospital cohort','High clinical relevance','Cross-agency dependency','Local cohort only','MI-GJ','Collect recognition and help-request times before assigning delay to dispatch.','Hospital and EMS research team','Link hospital history and EMS events with consent.'],
['G05','Remote feeder-to-ambulance handoff','Interoperability','T12–T23','Qualitative evidence','Potential continuity gap','Integrate with 108','Unquantified','AP-QUAL','Test shared rendezvous status and timestamp capture with existing feeder teams.','Tribal health services and dispatch','Observe paired crews and capture handoff failures.'],
['G06','Ambulance availability at peak demand','Resource','T08–T09','Research opportunity','Potential queue failure','Requires dispatch history','Unquantified','PH-25','Separate fleet status, queued calls, unresolved requests and duplicate reports.','Dispatch operations','Measure queue length by staffing and demand windows.'],
['G07','Cross-service event reconciliation','Communication','T03–T10','Architecture documented','Potential duplicated work','Contracts and permissions','Unquantified','112','Compare shared incident IDs and acknowledgment between control rooms.','ERSS and health operators','Audit matched incident handoffs without exposing patient identities.']
];
export const comparison=[
['Unified emergency intake','ERSS / 112','Officially described','Integrate through authorized state routing and event interfaces.','112'],
['Location and computer-aided dispatch','ERSS and EMRI','Documented capabilities','Test pickup-point versus patient-point capture and rural landmark handling.','EMRI'],
['Feeder access','Andhra Pradesh','Implementation studied','Test transfer coordination with existing feeder teams.','AP-QUAL'],
['Clinical referral network','Goa STEMI','Implementation studied','Compare disease-specific workflows before attempting a general capability registry.','STEMI-GA'],
['Route to physical patient and extraction','EmergX hypothesis','Unvalidated research opportunity','Test separate curb, contact and extraction timestamps before designing software.','MH-22'],
['ERSS modernization','MHA ERSS 2.0','Government guidance','Confirm local rollout and interfaces before estimating overlap.','ERSS-2']
];
export const acquisitions=[
['Tamil Nadu 108','TNHSP','Public application located','Request 2024–2026 de-identified event data, clock definitions, linkage keys and disposition fields.','TN-DATA'],
['Jaipur dispatch and access','Rajasthan NHM and ERC','Request drafted','Seek district-level logs, vehicle stop, contact and extraction clocks, with one-way project IDs.','RAJ'],
['Hospital capability and acceptance','State health authority and hospitals','Scoping','Seek staffed capability by shift and de-identified destination acknowledgment timestamps.','CAG-TN'],
['Corridor incident data','NHAI and concessionaires','Scoping','Seek corridor-level incident and resource logs, station hours and coverage metadata.','1033'],
['Maharashtra district intervals','State Department of Health','Published aggregates only','Seek source extract and variable definitions for comparable time windows.','MH-22']
];
export const roles={
'Driver':['Where could the vehicle stop safely?','Which road widths, turns, parking or barriers affected access?','When were vehicle stop and crew departure recorded?'],
'EMT':['When did you first physically reach the patient?','Which equipment and personnel were required for extraction?','How was responsibility transferred at destination?'],
'Dispatcher':['How are uncertain or duplicate locations resolved?','What happens when each suitable vehicle is busy?','How do other agencies acknowledge a handoff?'],
'Traffic police':['Who requests scene access or a road closure?','How are reports linked with ambulance or rescue dispatch?','Which bottlenecks could be reliably recorded?'],
'Hospital personnel':['Who confirms capability and readiness?','How do you record refusal, diversion or secondary referral?','When does the receiving team assume responsibility?']
};
