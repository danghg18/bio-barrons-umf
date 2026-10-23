import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

// A representative account size, with synthetic records only. Two authenticated
// tabs must not announce every unchanged row again on each cloud refresh.
const sources = await Promise.all(['personal-records','user-storage'].map(name => readFile(new URL('../assets/js/'+name+'.js',import.meta.url),'utf8')));
const disk = new Map();
let writes = 0, unrelatedReads = 0;
function tab() {
  const window = Object.assign(new EventTarget(), {localStorage:{
    get length(){return disk.size;}, key:i=>[...disk.keys()][i],
    getItem(key){if(key.includes('bb.analytics.v1')) unrelatedReads++; return disk.get(key) ?? null;},
    setItem(key,value){if(disk.get(key)!==value) writes++; disk.set(key,value);},
    removeItem:key=>disk.delete(key)
  }});
  const document = new EventTarget();
  const context = vm.createContext({window,document,CustomEvent});
  sources.forEach(source=>vm.runInContext(source,context));
  window.BBUserStorage.activate('performance-owner');
  return {storage:window.BBUserStorage,document};
}
const remote = {};
for(let i=0;i<600;i++) remote['bb.highlight.v1:'+i]={version:1,id:String(i),chapterNum:11,color:'yellow',anchor:{quote:'Synthetic passage '+i}};
for(let i=0;i<400;i++) remote['bb.analytics.v1:attempt:'+i]={version:1,id:String(i),selected:['A'],at:'2026-10-23T10:00:00Z'};
const a=tab(); a.storage.hydrate(remote);
const b=tab(); b.storage.hydrate(remote);
writes=0;
a.storage.hydrate(remote); b.storage.hydrate(remote);
assert.equal(writes,0,'Repeated identical cloud snapshots across tabs must not rewrite 1,000 records and trigger storage-event storms');
unrelatedReads=0;
assert.equal(a.storage.entries('bb.highlight.v1:').length,600);
assert.equal(unrelatedReads,0,'Reading highlights must not deserialize unrelated quiz history');
let events=0;
a.document.addEventListener('bb:cache-change',()=>events++);
for(let i=0;i<100;i++) a.storage.acceptPersonal('bb.highlight.v1:'+i,remote['bb.highlight.v1:'+i]);
assert.equal(events,0,'Unchanged upload acknowledgements must not invalidate every consumer');
const changed={...remote['bb.highlight.v1:0'],color:'pink'};
a.storage.set('bb.highlight.v1:0',changed);
const revision=a.storage.snapshot().pending['bb.highlight.v1:0'];
a.storage.acceptPersonal('bb.highlight.v1:0',changed,revision);
assert.equal(a.storage.snapshot().pending['bb.highlight.v1:0'],undefined,'An unchanged payload still acknowledges its pending revision');
const deleted={...changed,deleted:true};
a.storage.acceptPersonal('bb.highlight.v1:0',deleted);
assert.equal(events,1,'A real remote deletion must still notify consumers');
assert.equal(a.storage.get('bb.highlight.v1:0').deleted,true);
console.log('PASS 1,000-record sync: unchanged cross-tab hydration, scoped reads, quiet acknowledgements, durable writes and deletion invalidation');
