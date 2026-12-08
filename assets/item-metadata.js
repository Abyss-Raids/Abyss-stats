/** Normalize public Forever item metadata without trusting API HTML or remote image hosts. */
const ICON_CDN = 'https://wow.zamimg.com/images/wow/icons/large/';
const API_BASE = 'https://forever.warcraftdb.com';
const allowedHost = host => /(^|\.)(warcraftdb\.com|wowhead\.com|zamimg\.com)$/.test(host);
const qualityNames={poor:0,common:1,uncommon:2,rare:3,epic:4,legendary:5,artifact:6,heirloom:7};

export function normalizeQuality(input){
 const value=input&&typeof input==='object'?(input.id??input.value??input.name??input.label):input;
 if(typeof value==='number')return Number.isInteger(value)&&value>=0&&value<=7?value:null;
 if(typeof value!=='string')return null;
 const trimmed=value.trim().toLowerCase();
 if(/^[0-7]$/.test(trimmed))return Number(trimmed);
 return Object.hasOwn(qualityNames,trimmed)?qualityNames[trimmed]:null;
}
export function normalizeIcon(input){
 const raw=typeof input==='string'?input:input&&typeof input==='object'?(input.url??input.large??input.src??input.filename??input.name??input.path):'';
 if(typeof raw!=='string'||!raw.trim())return '';
 const value=raw.trim();
 if(/^https?:\/\//i.test(value)||value.startsWith('/')){
  try{const url=new URL(value,API_BASE);return url.protocol==='https:'&&allowedHost(url.hostname)?url.href:'';}catch(_){return '';}
 }
 const slug=value.replace(/\\/g,'/').split('/').pop().replace(/\.(blp|png|jpg|jpeg|tga)$/i,'').toLowerCase();
 return /^[a-z][a-z0-9_]{2,100}$/.test(slug)?ICON_CDN+slug+'.jpg':'';
}
export function normalizeItemMetadata(json){
 const base=json?.data?.item??json?.data??json?.result?.item??json?.result??json?.item??json??{};
 return {
  iconUrl:normalizeIcon(base.icon??base.icon_url??base.iconUrl??base.iconName),
  quality:normalizeQuality(base.quality??base.itemQuality??base.rarity??base.q??base.qualityId),
  name:typeof base.name==='string'?base.name.trim().slice(0,200):'',
 };
}
export function itemMetadataURL(id){
 if(!Number.isSafeInteger(id)||id<=0)throw new RangeError('Item ID must be a positive safe integer');
 return API_BASE+'/api/v1/tooltip/item/'+id;
}
