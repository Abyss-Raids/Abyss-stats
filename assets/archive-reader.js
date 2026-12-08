// PlusOneArchive-1: restricted data-only Lua SavedVariables reader.
// This is a parser, not a Lua interpreter. Never execute uploaded Lua.
const enc = new TextEncoder();
const dec = new TextDecoder('utf-8',{fatal:true});
const MAX_FILE = 32*1024*1024;
export function readPlusOneArchive(text){
 if(typeof text!=='string'||enc.encode(text).length>MAX_FILE)throw Error('Archive exceeds 32 MiB input limit');
 let pos=0;
 const fail=msg=>{throw Error(msg+' at offset '+pos);};
 const skip=()=>{while(pos<text.length){if(/\s/.test(text[pos]))pos++;else if(text.startsWith('--',pos)){if(text.startsWith('--[',pos))fail('Block comments not supported');while(pos<text.length&&text[pos]!=='\n')pos++;}else break;}};
 const take=c=>{skip();if(text[pos]!==c)fail('Expected '+c);pos++;};
 const integer=()=>{skip();const m=/^\d+/.exec(text.slice(pos,pos+32));if(!m)fail('Expected integer');pos+=m[0].length;const n=Number(m[0]);if(!Number.isSafeInteger(n))fail('Invalid integer');return n;};
 function quoted(){
  skip();const q=text[pos++];if(q!=='"'&&q!=="'")fail('Expected quoted string');const result=[];let start=pos;
  while(pos<text.length){const c=text[pos++];if(c===q){result.push(text.slice(start,pos-1));return result.join('');}
   if(c==='\r'||c==='\n')fail('Unescaped newline');if(c!=='\\')continue;
   result.push(text.slice(start,pos-1));const e=text[pos++];if(e===undefined)fail('Unfinished escape');
   if(/[0-9]/.test(e)){
    pos--;const b=[];while(true){const m=/^\d{1,3}/.exec(text.slice(pos,pos+3));if(!m)fail('Expected decimal byte');pos+=m[0].length;const v=Number(m[0]);if(v>255)fail('Decimal byte out of range');b.push(v);if(text[pos]==='\\'&&/[0-9]/.test(text[pos+1]||'')){pos++;continue;}break;}
    result.push(dec.decode(Uint8Array.from(b)));
   }else if(e==='\n')result.push('\n');
   else if(e==='\r'){if(text[pos]==='\n')pos++;result.push('\n');}
   else {const map={a:'\x07',b:'\b',f:'\f',n:'\n',r:'\r',t:'\t',v:'\v','\\':'\\','"':'"',"'":"'"};if(!Object.hasOwn(map,e))fail('Unsupported string escape');result.push(map[e]);}
   start=pos;
  }fail('Unterminated string');
 }
 function value(depth){skip();const c=text[pos];if(c==='"'||c==="'")return quoted();if(c==='{')return table(depth+1);return integer();}
 function table(depth){if(depth>5)fail('Too many nested tables');take('{');const t=new Map();let implicit=1;
  while(true){skip();if(text[pos]==='}'){pos++;return t;}let k,v;
   if(text[pos]==='['){pos++;skip();k=text[pos]==='"'||text[pos]==="'"?quoted():integer();take(']');take('=');v=value(depth);}
   else if(/[A-Za-z_]/.test(text[pos]||'')){const m=/^[A-Za-z_][A-Za-z_0-9]*/.exec(text.slice(pos,pos+128));k=m[0];pos+=k.length;take('=');v=value(depth);}
   else{k=implicit++;v=value(depth);}
   if(t.has(k))fail('Duplicate table key');t.set(k,v);skip();if(text[pos]===','||text[pos]===';'){pos++;continue;}if(text[pos]!=='}')fail('Expected table separator');
  }
 }
 skip();if(!text.startsWith('PlusOneArchiveDB',pos))fail('Expected PlusOneArchiveDB');pos+='PlusOneArchiveDB'.length;take('=');const root=table(1);skip();if(text[pos]===';'){pos++;skip();}if(pos!==text.length)fail('Unexpected trailing data');
 if(root.get('schema')!=='PlusOneArchive-1'||!(root.get('sessions') instanceof Map))throw Error('Unsupported archive schema');
 for(const k of root.keys())if(!['schema','sessions','rotationCutoff','lastUpdatedAt'].includes(k))throw Error('Unexpected archive field '+k);
 for(const k of ['rotationCutoff','lastUpdatedAt'])if(!Number.isSafeInteger(root.get(k))||root.get(k)<0)throw Error('Invalid '+k);
 const out=[];
 for(const [id,record] of root.get('sessions')){
  if(typeof id!=='string'||!id||id.length>256||!(record instanceof Map)||record.size!==3)throw Error('Invalid session record');
  const revision=record.get('updatedAt'),len=record.get('byteLength'),chunks=record.get('chunks');
  if(!Number.isSafeInteger(revision)||revision<=0||!Number.isSafeInteger(len)||len<=0||len>MAX_FILE||!(chunks instanceof Map)||chunks.size===0)throw Error('Invalid metadata for '+id);
  const ordered=[];let count=0;
  for(let i=1;i<=chunks.size;i++){const chunk=chunks.get(i);if(typeof chunk!=='string')throw Error('Missing chunk '+i+' for '+id);const n=enc.encode(chunk).length;if(!n||n>4096)throw Error('Invalid chunk length for '+id);count+=n;if(count>len)throw Error('Length mismatch for '+id);ordered.push(chunk);}
  if(count!==len)throw Error('Length mismatch for '+id);
  let payload;try{payload=JSON.parse(ordered.join(''));}catch(e){throw Error('Invalid session JSON for '+id+': '+e.message);}
  if(payload?.schema!=='PlusOneRaidHistory-7'||payload?.session?.sessionId!==id||payload.session.id!==id||!Number.isSafeInteger(payload.session.endedAt)||payload.session.endedAt<=0)throw Error('Invalid session envelope for '+id);
  out.push({sessionId:id,updatedAt:revision,payload});
 }
 return out;
}
export function chooseArchiveRevisions(records){
 const byId=new Map();
 for(const row of records){
  const old=byId.get(row.sessionId);
  if(!old||row.updatedAt>old.updatedAt)byId.set(row.sessionId,row);
  else if(row.updatedAt===old.updatedAt&&JSON.stringify(row.payload)!==JSON.stringify(old.payload))throw Error('Conflicting archive revisions for '+row.sessionId);
 }
 return [...byId.values()];
}
