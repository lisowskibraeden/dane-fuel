import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {collectGasBuddy} from './gasbuddy.mjs';
import {countyAddressMatch} from './county.mjs';
import {collectKwikTrip} from './kwiktrip.mjs';
import {collectChains} from './chains.mjs';
import {TOWNS,mergeStations,censusMatch} from './core.mjs';
import {combineStations} from './merge.mjs';
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
// Standalone GasBuddy attempts never replace the site's working fallback data.
const gasbuddyOnly=process.argv.includes('--gasbuddy-only');
const DATA=path.join(ROOT,gasbuddyOnly?'work/gasbuddy/prices.json':'site/data/prices.json');
const CACHE=path.join(ROOT,gasbuddyOnly?'work/gasbuddy/county-cache.json':'site/data/county-cache.json');
const attemptedAt=new Date().toISOString();
const read=async(p,fallback)=>{try{return JSON.parse(await fs.readFile(p,'utf8'))}catch(e){if(e.code==='ENOENT')return fallback;throw e}};
const previous=await read(DATA,{schemaVersion:1,stations:[],lastSuccessAt:null});
const cache=await read(CACHE,{});
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const limited=process.argv.includes('--smoke')?TOWNS.slice(0,1):TOWNS;
const gasbuddy=await collectGasBuddy({towns:limited,standardChrome:process.argv.includes('--standard-chrome'),headless:!process.argv.includes('--headed'),channel:process.argv.includes('--chrome')?'chrome':undefined});
const pages=gasbuddy.pages,fresh=[...gasbuddy.stations];
const fatal=gasbuddy.fatal,gasbuddyOk=gasbuddy.stations.length>0;
if(fatal)console.error(fatal);
// Always add prices the chains publish themselves: they cover stores without a recent GasBuddy report.
// A blocked GasBuddy request is not retried or bypassed; its earlier reports are kept.
let official={stations:[],pages:[]};
if(!gasbuddyOnly){
 const getJSON=async(url,{headers,...options}={})=>{
  const r=await fetch(url,{...options,signal:AbortSignal.timeout(20000),headers:{'User-Agent':'DaneFuel/1.0',...headers}});
  if(!r.ok)throw Error(`${new URL(url).hostname} HTTP ${r.status}`);
  return r.json();
 };
 const [kwik,chains]=await Promise.all([collectKwikTrip({getJSON}),collectChains({getJSON})]);
 official={stations:[...kwik.stations,...chains.stations],pages:[...kwik.pages,...chains.pages]};
 fresh.push(...official.stations);
}
// Confirm county from full street address using the free Census Geocoder.
// Unmatched/ambiguous addresses never enter the Dane County ranking.
const unique=mergeStations([],fresh);let geocodeErrors=0;
async function verifyCounty(station){
 if(station.countyAuthority==='Kwik Trip county field'&&station.countyFips==='55025')return;
 const key=`${station.address}, ${station.city}, WI`.toUpperCase();
 let entry=cache[key];
 if(!entry || Date.now()-Date.parse(entry.checkedAt)>(entry.countyFips?180:7)*86400e3 || (!entry.countyFips&&station.postalCode&&entry.checkedWithPostalCode!==station.postalCode)){
  try{
   const u=new URL('https://geocoding.geo.census.gov/geocoder/geographies/onelineaddress');
   u.search=new URLSearchParams({address:key+(station.postalCode?' '+station.postalCode:''),benchmark:'Public_AR_Current',vintage:'Current_Current',format:'json'}).toString();
   const r=await fetch(u,{signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error(`Geocoder HTTP ${r.status}`);
   const match=censusMatch(await r.json());
   entry={...(match||{countyFips:null}),checkedAt:new Date().toISOString(),checkedWithPostalCode:station.postalCode||null};
   cache[key]=entry;
  }catch{geocodeErrors++;entry=null}
  await pause(300);
 }
 // County address points can confirm new or differently formatted addresses.
 if(!entry?.countyFips&&entry?.countyFallbackVersion!==1){
  try{
   const match=await countyAddressMatch(station,async u=>{
    const r=await fetch(u,{signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error(`County data HTTP ${r.status}`);return r.json();
   });
   entry={...(entry||{countyFips:null}),...(match||{}),countyFallbackVersion:1,checkedAt:new Date().toISOString()};cache[key]=entry;
  }catch{geocodeErrors++}
 }
 station.countyAuthority=entry?.countyFips?(entry.countyAuthority||'US Census Geocoder'):null;
 station.countySource=entry?.countySource||null;
 station.countyFips=entry?.countyFips||null;
 station.countyVerifiedAt=entry?.countyFips?entry.checkedAt:null;
}
// Three independent address checks at a time keep the free runner bounded.
for(let i=0;i<unique.length;i+=3){
 await Promise.all(unique.slice(i,i+3).map(verifyCounty));
 if(i%24===0)console.log(`County checks: ${Math.min(i+3,unique.length)}/${unique.length}`);
}
const success=unique.some(s=>s.countyFips==='55025');
const merged=combineStations(previous.stations||[],unique);
const officialSources=[...new Set(official.stations.map(s=>s.source))];
const source=[gasbuddyOk?'GasBuddy':null,...officialSources].filter(Boolean).join(' + ')||previous.source||'GasBuddy';
// Older files have no gasbuddySuccessAt; their source names whichever feed succeeded.
const gasbuddySuccessAt=gasbuddyOk?new Date().toISOString():previous.gasbuddySuccessAt||(previous.source==='GasBuddy'?previous.lastSuccessAt:null)||null;
const incomplete=!gasbuddyOk||pages.some(p=>!['ok','empty'].includes(p.status))||official.pages.some(p=>p.status==='error')||geocodeErrors>0;
const message=!success?fatal||'No usable station prices were retrieved. Saved prices have not been marked fresh.':[
 gasbuddyOk?`GasBuddy: ${gasbuddy.inventoryCount} unique station listings checked across configured Dane-area communities, including all available pagination; ${gasbuddy.stations.length} regular-price reports retrieved.`:'GasBuddy was unavailable. Its earlier reports are kept with their original times until they are 24 hours old.',
 official.stations.length?`${official.stations.length} regular quotes from the chains themselves (${officialSources.join(', ')}). Their times indicate retrieval; they do not supply price-change times.`:null,
 official.pages.some(p=>p.status==='error')?`${official.pages.filter(p=>p.status==='error').length} chain store checks failed.`:null,
 'Only recent Dane County matches are ranked; missing or outdated reports do not establish a current price.'].filter(Boolean).join(' ');
const result={schemaVersion:1,gasbuddyError:fatal,gasbuddyOk,gasbuddySuccessAt,inventoryCount:gasbuddy.inventoryCount,source,fuel:'regular',scope:'Dane County, Wisconsin',attemptedAt,lastSuccessAt:success?new Date().toISOString():previous.lastSuccessAt,status:success?(incomplete?'partial':'ok'):'failed',message,geocodeErrors,pages,chainPages:official.pages,stations:merged};
await fs.mkdir(path.dirname(DATA),{recursive:true});
await fs.writeFile(DATA+'.tmp',JSON.stringify(result,null,2)+'\n');await fs.rename(DATA+'.tmp',DATA);
await fs.writeFile(CACHE,JSON.stringify(cache,null,2)+'\n');
console.log(result.message);
console.log(`Saved attempt: ${DATA}`);
for(const p of [...pages,...official.pages].filter(p=>p.status==='error'||p.status==='blocked'))console.error(`${p.town}: ${p.status}${p.error?': '+p.error:''}`);
console.log(`${result.status}: ${unique.length} new reports; ${unique.filter(s=>s.countyFips==='55025').length} county-verified.`);
if(!success||(process.argv.includes('--require-gasbuddy')&&(!gasbuddyOk||gasbuddy.pages.some(p=>!['ok','empty'].includes(p.status)))))process.exitCode=1;
