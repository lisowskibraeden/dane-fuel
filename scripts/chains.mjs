// Prices that chains publish on their own public store pages. No keys, sign-in or cookies.
// A refused request is recorded and not retried or worked around.
export const SEVEN_ELEVEN_SEARCH='https://www.7-eleven.com/api/v5/stores/search';
const SEVEN_ELEVEN_QUERY={lat:43.0731,lon:-89.4012,radius:35,features:'',limit:50,currentLat:43.0731,currentLon:-89.4012,selectedFeatures:[]};
const BRANDS={'7-eleven':'7-Eleven',speedway:'Speedway'};
const valid=p=>Number.isFinite(p)&&p>=.5&&p<=20;
// No price-change time is supplied, so only the retrieval time is recorded.
const quote=(fields,observedAt)=>({state:'WI',fuel:'regular',reportedAt:null,observedAt,timeBasis:'retrieved',membership:false,payment:'unspecified',...fields});
export function parseSevenEleven(payload,observedAt){
 if(!Array.isArray(payload?.results))throw Error('7-Eleven response has no results array');
 return payload.results.flatMap(s=>{
  const name=BRANDS[s.brand?.slug],grades=(s.fuel_data?.grades||[]).filter(g=>g.abbr==='RUL'&&/^regular$/i.test(g.name||''));
  // Prices are whole tenths of a cent: 2959 means $2.959.
  const price=grades.length===1&&Number.isInteger(grades[0].price)?grades[0].price/1000:NaN;
  if(!name||s.state!=='WI'||!s.id||!s.address||!s.city||!valid(price))return [];
  return [quote({id:`7-eleven:${s.id}`,name,address:s.address,city:s.city,...(/^\d{5}$/.test(s.postal_code||'')?{postalCode:s.postal_code}:{}),price,source:'7-Eleven',url:'https://www.7-eleven.com/locator'},observedAt)];
 });
}
export async function collectChains({getJSON,log=console.log}={}){
 const page={town:'7-Eleven and Speedway',url:SEVEN_ELEVEN_SEARCH,status:'error',count:0};let stations=[];
 try{
  stations=parseSevenEleven(await getJSON(SEVEN_ELEVEN_SEARCH,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(SEVEN_ELEVEN_QUERY)}),new Date().toISOString());
  page.status=stations.length?'ok':'no-reports';page.count=stations.length;
 }catch(e){page.error=String(e.message).slice(0,250)}
 log(`7-Eleven and Speedway: ${stations.length} regular quotes from their store search.`);
 return {stations,pages:[page]};
}
