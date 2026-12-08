/**
 * Static build-time metadata enrichment for Forever equipment. Imported raid
 * exports are never edited. The browser keeps the Wowhead tooltips it already has.
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import {normalizeItemMetadata} from '../assets/item-metadata.js';

const providers=[
  id=>'https://forever.warcraftdb.com/api/v1/tooltip/item/'+id,
  id=>'https://thewowdb.com/api/v1/tooltip/forever/item/'+id,
  id=>'https://umbralmarket.com/api/forever/v1/item/'+id+'/tooltip',
  // Wowhead's Forever tooltip is the same content currently working on hover.
  id=>'https://nether.wowhead.com/forever/tooltip/item/'+id,
];
const CACHE_AGE=30*24*60*60*1000;
const MAX_NEW_LOOKUPS=650;
const TIMEOUT=3500;
const hasIcon=m=>Boolean(m.icon||m.iconUrl);
function sanitizeMetadata(meta){
 const iconUrl=String(meta.iconUrl||'');
 const match=iconUrl.match(/\/icons\/(?:large|medium|small)\/([a-z0-9_]+)\.(?:jpg|jpeg|png)$/i);
 return {
  icon:match?match[1].toLowerCase():'',
  iconUrl:iconUrl,
  quality:Number.isInteger(meta.quality)&&meta.quality>=0&&meta.quality<=7?meta.quality:null,
  name:String(meta.name||'').slice(0,180),
 };
}
async function fetchProvider(url,request){
 const ctrl=new AbortController();
 const timeout=setTimeout(()=>ctrl.abort(),TIMEOUT);
 try{
  const response=await request(url,{signal:ctrl.signal,headers:{Accept:'application/json'}});
  if(!response.ok)return null;
  const raw=await response.json();
  const meta=sanitizeMetadata(normalizeItemMetadata(raw));
  return hasIcon(meta)||meta.quality!==null?meta:null;
 }catch(_){return null;}
 finally{clearTimeout(timeout);}
}
export async function fetchForeverMetadata(id,{request=fetch}={}){
 if(!Number.isSafeInteger(id)||id<=0)return null;
 let result={icon:'',iconUrl:'',quality:null,name:''};
 for(const url of providers){
  const found=await fetchProvider(url(id),request);
  if(found){
   result={icon:result.icon||found.icon,iconUrl:result.iconUrl||found.iconUrl,
    quality:result.quality??found.quality,name:result.name||found.name};
  }
  if(hasIcon(result)&&result.quality!==null)break;
 }
 return hasIcon(result)||result.quality!==null?result:null;
}
export async function enrichItemMetadata(items,{cacheFile,request=fetch,workers=7,log=()=>{}}={}){
 const byId=new Map(items.filter(item=>Number.isSafeInteger(item.id)&&item.id>0)
  .map(item=>[item.id,item]));
 const result=new Map();
 let cache={};
 if(cacheFile)try{cache=JSON.parse(await fs.readFile(cacheFile,'utf8'));}catch(_){}
 const now=Date.now(),pending=[];
 for(const [id,item] of byId){
  if(item.icon&&(item.quality!==null&&item.quality!==undefined))continue;
  const record=cache[id];
  if(record&&record.at&&now-record.at<CACHE_AGE){
   result.set(id,record.data);
   if((record.data.icon||record.data.iconUrl)&&(record.data.quality!==null))continue;
  }
  pending.push(id);
 }
 const toFetch=pending.slice(0,MAX_NEW_LOOKUPS);let next=0;
 const worker=async()=>{
  while(next<toFetch.length){
   const id=toFetch[next++];
   const remote=await fetchForeverMetadata(id,{request});
   if(!remote)continue;
   const prior=result.get(id)||{};
   const data={icon:remote.icon||prior.icon||'',iconUrl:remote.iconUrl||prior.iconUrl||'',
    quality:remote.quality??prior.quality??null,name:remote.name||prior.name||''};
   result.set(id,data);
   cache[id]={at:now,data};
  }
 };
 await Promise.all(Array.from({length:Math.min(Math.max(1,workers),toFetch.length)},()=>worker()));
 if(cacheFile){
  await fs.mkdir(path.dirname(cacheFile),{recursive:true});
  await fs.writeFile(cacheFile,JSON.stringify(cache)+'\n');
 }
 const resolvedIcon=[...result.values()].filter(hasIcon).length;
 const resolvedQuality=[...result.values()].filter(x=>x.quality!==null).length;
 log('FOREVER METADATA: '+byId.size+' item IDs, '+pending.length+' missing fields, '+toFetch.length+
  ' requested; '+resolvedIcon+' with icons, '+resolvedQuality+' with quality.');
 return {metadata:result,requested:toFetch.length,resolvedIcon,resolvedQuality,pending:pending.length};
}
