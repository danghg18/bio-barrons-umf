import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
const disk=new Map(), document=new EventTarget(), window=new EventTarget();
Object.assign(window,{localStorage:{getItem:k=>disk.get(k)??null,setItem:(k,v)=>disk.set(k,v),removeItem:k=>disk.delete(k),key:i=>[...disk.keys()][i],get length(){return disk.size;}}});
let busy=false;
const context={window,document,CustomEvent,Date,JSON,Map,Set,setTimeout,navigator:{locks:{request:async(name,options,fn)=>{
 assert.equal(options.ifAvailable,true);return fn(busy?null:{name});
}}},crypto:globalThis.crypto};
for(const file of ['personal-records','user-storage','simulation-core','simulation-store']){
 try{vm.runInNewContext(await readFile(new URL(`../assets/js/${file}.js`,import.meta.url),'utf8'),context);}catch(e){if(e.code!=='ENOENT')throw e;}
}
const storage=window.BBUserStorage, store=window.BBSimulationStore, core=window.BBSimulationCore;
assert.ok(store,'Simulation persistence API exists');
const bank={chapterNum:1,questions:Array.from({length:35},(_,i)=>({id:String(i),correct:['A','B'],options:[...'ABCDE'].map(letter=>({letter,text:letter})),prompt:'Test'}))};
const make=()=>core.create([bank],core.allocate([bank]),0,Date.now(),crypto.randomUUID());
let run=await store.create(make(),'guest');
assert.equal(store.list().length,1);
const guestId=run.id;
busy=true;
await assert.rejects(store.update(run.id,run.revision,'guest',{type:'answer',index:0,selected:['B']}),/altă filă/);
assert.equal(store.get(run.id).revision,run.revision);
busy=false;
run=await store.update(run.id,run.revision,'guest',{type:'answer',index:0,selected:['A']});
await assert.rejects(store.update(run.id,0,'guest',{type:'answer',index:1,selected:['B']}),/altă filă/);
assert.equal(store.get(run.id).answers[1].length,0);
run=await store.update(run.id,run.revision,'guest',{type:'finish'});assert.equal(run.result.points,.5);
const frozen=JSON.stringify(run);
await assert.rejects(store.update(run.id,run.revision,'guest',{type:'answer',index:0,selected:['A','B']}),/predat/);
assert.equal(JSON.stringify(store.get(run.id)),frozen);
storage.activate('alice');assert.equal(store.list().length,1);assert.equal(store.get(guestId).id,guestId);
let own=await store.create(make(),'alice');storage.hydrate({});
assert.equal(Object.keys(storage.snapshot().pending).filter(k=>k.startsWith('bb.simulation.')).length,2,'Real local simulations are queued for cloud migration');
storage.hydrate({['bb.simulation.v1:'+own.id]:{version:99}});assert.equal(store.get(own.id).version,1,'Cloud cannot overwrite local simulations');
storage.activate('bob');await assert.rejects(store.update(own.id,0,'alice',{type:'finish'}),/contul/);
storage.activate('guest');assert.equal(store.list().length,1);
let timed=make();timed.deadline=Date.now()-1000;timed=await store.create(timed,'guest');
timed=await store.update(timed.id,timed.revision,'guest',{type:'answer',index:0,selected:['A','B']});
assert.equal(timed.status,'completed');assert.equal(timed.result.points,0);assert.equal(timed.completedAt,timed.deadline);
await store.remove(timed.id,'guest');assert.equal(store.get(timed.id),null);assert.equal(storage.get('bb.simulation.v1:'+timed.id).deleted,true);
console.log('Simulation storage: owner isolation, cloud migration, stale writes, immutable submission and expired deadline passed.');

// Only the failing simulation should become temporary. Keep the same outbox
// revision when a tab reloads, even if a different owner signs in first.
const tab=window.sessionStorage=Object.create({
 getItem(k){return this[k]??null;},setItem(k,v){this[k]=v;},removeItem(k){delete this[k];}
});
const write=window.localStorage.setItem;
storage.activate('alice');
window.localStorage.setItem=(key,value)=>{
 if(key.includes('bb.simulation.v1'))throw Error('Quota');
 write(key,value);
};
const draft=await store.create(make(),'alice'),key='bb.simulation.v1:'+draft.id;
const pending=storage.pending(key);
assert.ok(pending);assert.equal(store.locationOf(draft.id),'tab');
storage.activate('bob');assert.equal(store.get(draft.id),null);
storage.activate('alice');assert.equal(storage.pending(key),pending);
assert.equal(store.locationOf(draft.id),'tab');
window.localStorage.setItem=write;
storage.activate('guest');storage.activate('alice');
assert.equal(store.locationOf(draft.id),'local');
assert.equal(storage.pending(key),pending);assert.equal(Object.keys(tab).length,0);
const reordered=Object.fromEntries(Object.entries(store.get(draft.id)).reverse());
storage.hydrate({[key]:reordered});
assert.equal(storage.snapshot().backups.filter(b=>b.key===key).length,0,'Cloud property order must not duplicate entire tests in backups');
assert.equal(storage.pending(key),null);
window.localStorage.setItem=(name,value)=>{
 if(name.includes('bb.simulation.v1'))throw Error('Quota');
 write(name,value);
};
const remote={...make(),owner:'alice',revision:1};
storage.hydrate({[key]:reordered,['bb.simulation.v1:'+remote.id]:remote});
assert.equal(store.locationOf(remote.id),'cloud','Synced tests remain accessible without duplicating them in the tab');
assert.equal(Object.keys(tab).length,0);
console.log('Simulation storage: temporary drafts preserve account boundaries, pending revisions and recovery without duplicate backups.');
