import test from 'node:test';
import assert from 'node:assert/strict';
import {combineStations,sameKwikTrip} from '../scripts/merge.mjs';
import {eligibleStations} from '../scripts/core.mjs';
const now=Date.parse('2026-12-21T20:00:00Z'),ago=h=>new Date(now-h*3600e3).toISOString();
const gb=(id,name,address,city,h,price=3)=>({id,name,address,city,state:'WI',fuel:'regular',price,reportedAt:ago(h),observedAt:ago(0),payment:'credit',source:'GasBuddy',countyFips:'55025'});
const kt=(id,address,city,h=0,price=3.1)=>({id:`kwiktrip:${id}`,name:`Kwik Trip #${id}`,address,city,state:'WI',fuel:'regular',price,reportedAt:null,observedAt:ago(h),timeBasis:'retrieved',payment:'unspecified',source:'Kwik Trip',countyFips:'55025'});
test('a GasBuddy outage keeps earlier GasBuddy reports with their original times',()=>{
 const shell=gb('1','Shell','1 Main St','Madison',5),old=gb('2','BP','2 Main St','Madison',30);
 const merged=combineStations([shell,old],[kt(9,'9 TOWER DR','SUN PRAIRIE')],{now});
 assert.equal(merged.find(s=>s.id==='1').reportedAt,shell.reportedAt);
 assert.deepEqual(eligibleStations(merged,{now}).map(s=>s.id).sort(),['1','kwiktrip:9']);
});
test('a Kwik Trip outage keeps earlier store-feed quotes, and week-old reports are dropped',()=>{
 const merged=combineStations([kt(9,'9 TOWER DR','SUN PRAIRIE',4),gb('2','BP','2 Main St','Madison',8*24)],[gb('1','Shell','1 Main St','Madison',1)],{now});
 assert.deepEqual(merged.map(s=>s.id).sort(),['1','kwiktrip:9']);
});
test('one store listed by both sources appears once, using the newer quote',()=>{
 const a=gb('5','Kwik Trip','9 Tower Dr','Sun Prairie',3);
 assert.deepEqual(combineStations([],[a,kt(9,'9 TOWER DR','SUN PRAIRIE')],{now}).map(s=>s.id),['kwiktrip:9']);
 assert.deepEqual(combineStations([],[a,kt(9,'9 TOWER DR','SUN PRAIRIE',10)],{now}).map(s=>s.id),['5']);
});
test('store matching tolerates spelling differences but not other stores or brands',()=>{
 const g=(address,city,name='Kwik Trip')=>gb('5',name,address,city,1);
 assert.ok(sameKwikTrip(g('4848 Cty Hwy V','De Forest'),kt(557,'4848 COUNTY ROAD V','DEFOREST')));
 assert.ok(sameKwikTrip(g('2402 W Broadway','Madison'),kt(965,'2402 W BROADWAY','MONONA')));
 assert.ok(!sameKwikTrip(g('916 Janesville St','Oregon'),kt(372,'951 JANESVILLE ST','OREGON')));
 assert.ok(!sameKwikTrip(g('401 North Main St','Verona'),kt(1,'401 NORTH TOWNE RD','DEFOREST')));
 assert.ok(!sameKwikTrip(g('9 Tower Dr','Sun Prairie','Shell'),kt(9,'9 TOWER DR','SUN PRAIRIE')));
});
