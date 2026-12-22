import test from 'node:test';
import assert from 'node:assert/strict';
import {parseSevenEleven,collectChains} from '../scripts/chains.mjs';
import {combineStations} from '../scripts/merge.mjs';
const at='2026-12-22T03:00:00Z';
const store={id:46052,brand:{slug:'speedway'},address:'2810 Fish Hatchery Road',city:'Fitchburg',state:'WI',postal_code:'53711',fuel_data:{grades:[{abbr:'MUL',name:'Mid-Grade',price:3599},{abbr:'RUL',name:'Regular',price:3099}]}};
test('7-Eleven search keeps regular prices for its Wisconsin brands only',()=>{
 const [s]=parseSevenEleven({results:[store]},at);assert.equal(s.price,3.099);assert.equal(s.name,'Speedway');assert.equal(s.timeBasis,'retrieved');
 for(const bad of [{state:'IL'},{brand:{slug:'stripes'}},{fuel_data:null},{fuel_data:{grades:[{abbr:'RUL',name:'Regular',price:0}]}}])assert.deepEqual(parseSevenEleven({results:[{...store,...bad}]},at),[]);
 assert.throws(()=>parseSevenEleven({},at));
});
test('a refused request is recorded without inventing prices',async()=>{
 const r=await collectChains({log:()=>{},getJSON:async()=>{throw Error('www.7-eleven.com HTTP 403')}});
 assert.deepEqual(r.stations,[]);assert.equal(r.pages[0].status,'error');assert.match(r.pages[0].error,/403/);
});
test('a Speedway listed by GasBuddy and 7-Eleven appears once',()=>{
 const gb={id:'77',name:'Speedway',address:'2810 Fish Hatchery Rd',city:'Madison',price:3.05,reportedAt:'2026-12-22T01:00:00Z',source:'GasBuddy'};
 assert.deepEqual(combineStations([gb],parseSevenEleven({results:[store]},at),{now:Date.parse(at)}).map(s=>s.id),['7-eleven:46052']);
});
