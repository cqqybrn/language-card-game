import data from '../content/first-batch/language-notes.json';
import type { DesignId } from '../content/first-batch';
const byId=new Map(data.records.map(r=>[r.cardId,r]));
export const NOTE_SOURCE_SHA256='788259457184474cf30a48a25548ee854c233b268e873ddf7c831f72a0d36107';
/** Display only; never used by question selection or battle effects. */
export function languageNote(id:DesignId){
  const r=byId.get(id);return r?.applicable?{noteText:r.noteText,exampleText:r.exampleText,glossLang:r.glossLang,exampleLang:id.startsWith('ja')?'ja':undefined}:null;
}
