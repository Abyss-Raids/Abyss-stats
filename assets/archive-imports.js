/**
 * Shared Node/browser selection of complete authoritative PlusOneArchive
 * snapshots. All inputs are data; never evaluate uploaded Lua.
 */
import {chooseArchiveRevisions} from './archive-reader.js';
import {makeSource,normalizeSource} from './parser.js';

export function selectArchiveSources(records){
 const selected=chooseArchiveRevisions(records);
 return selected.map(row=>{
  const filename=(row.sourceName||'PlusOneArchive.lua')+' / '+row.sessionId;
  const source=makeSource(row.payload,filename);
  const sessions=normalizeSource(source);
  if(sessions.length!==1||sessions[0].rawId!==row.sessionId){
   throw Error('Invalid authoritative archive session '+row.sessionId+' in '+filename);
  }
  return source;
 });
}
