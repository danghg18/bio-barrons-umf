/* Identity-scoped simulation records synchronized through the durable personal outbox. Web Locks serialize read/check/write
 * across tabs; revisions reject stale editors and completed results are immutable. */
(function () {
  'use strict';
  const storage = window.BBUserStorage, core = window.BBSimulationCore;
  const prefix = 'bb.simulation.v1:';
  function valid(run) {
    return run && !run.deleted && run.version === 1 && run.scoringVersion === core.SCORING && typeof run.id === 'string' &&
      ['active','completed'].includes(run.status) && Array.isArray(run.questions) && run.questions.length === (run.archiveId ? core.archiveEntry(run.archiveId)?.count : core.COUNT) &&
      Array.isArray(run.answers) && run.answers.length === run.questions.length;
  }
  function get(id) {
    const run = storage.get(prefix + id);
    return valid(run) && run.owner === storage.owner() ? run : null;
  }
  function list() {
    return storage.entries(prefix).filter(([,run]) => valid(run) && run.owner === storage.owner())
      .map(([,run])=>run).sort((a,b)=>b.startedAt-a.startedAt || a.id.localeCompare(b.id));
  }
  function locationOf(id) {
    const key = prefix + id, where = storage.recordLocation(key);
    // Synced history can be fetched again even when its local cache did not fit.
    if ((where === 'memory' || where === 'tab') && storage.owner() !== 'guest' &&
        window.BBPersonalRecords && !storage.pending(key)) return 'cloud';
    return where;
  }
  function lock(id, owner, operation) {
    if (!navigator.locks) return Promise.reject(new Error('Browserul nu permite salvarea sigură între file. Deschide testul într-un browser actualizat.'));
    // A queued writer can run before Chrome has delivered the first tab's
    // localStorage change. Reject overlapping edits instead of reading stale data.
    return navigator.locks.request(prefix + owner + ':' + id, {ifAvailable:true}, async acquired => {
      if (!acquired) throw new Error('Testul se salvează în altă filă. Verifică răspunsurile și repetă ultima modificare.');
      await storage.simulationsReady();
      await storage.refreshSimulation(prefix + id);
      if (owner !== storage.owner()) throw new Error('S-a schimbat contul. Deschide din nou simularea.');
      const saved = operation();
      await storage.flushSimulation(prefix + id);
      // Chrome delivers storage notifications to other renderers asynchronously.
      // Keep the lock briefly after writing to narrow that window. The revision
      // check still rejects editors that started from an older snapshot.
      await new Promise(resolve => setTimeout(resolve,10));
      if (owner !== storage.owner()) throw new Error('S-a schimbat contul. Deschide din nou simularea.');
      return saved;
    });
  }
  function save(run) {
    if (!storage.set(prefix + run.id,run)) throw new Error('S-a schimbat contul. Deschide din nou simularea.');
    document.dispatchEvent(new CustomEvent('bb:simulation-change',{detail:{id:run.id}}));
    return run;
  }
  function create(run, owner) {
    return lock(run.id,owner,()=>{
      if (!valid(run) || storage.get(prefix + run.id)) throw new Error('Simularea nu a putut fi creată. Încearcă din nou.');
      return save({...run,owner,revision:1});
    });
  }
  function update(id, revision, owner, operation) {
    return lock(id,owner,()=>{
      const run = get(id);
      if (!run) throw new Error('Simularea nu este disponibilă în acest cont.');
      if (run.status === 'completed') throw new Error('Testul a fost deja predat.');
      if (run.revision !== revision) throw new Error('Testul s-a schimbat în altă filă. Am încărcat răspunsurile salvate; repetă ultima modificare.');
      const now = Date.now(), expired = run.deadline !== null && now >= run.deadline;
      if (operation.type === 'finish' || expired) {
        run.completedAt = expired ? run.deadline : now;
        run.status = 'completed'; run.result = core.result(run);
        run.submissionId = crypto.randomUUID();
      } else if (operation.type === 'answer') {
        if (!Number.isInteger(operation.index) || operation.index < 0 || operation.index >= run.questions.length) throw new Error('Întrebarea nu este validă.');
        run.answers[operation.index] = core.normalize(operation.selected);
        run.answerEdits ||= {};
        const previous = run.answerEdits[operation.index];
        run.answerEdits[operation.index] = {id:crypto.randomUUID(), counter:(previous?.counter || 0)+1, selected:run.answers[operation.index], seen:[...new Set([...(previous?.seen || []), ...(previous ? [previous.id] : [])])]};
      } else throw new Error('Acțiunea nu este validă.');
      run.revision++;
      return save(run);
    });
  }
  function remove(id, owner) {
    return lock(id,owner,() => {
      const run = get(id);
      if (!run) return;
      save({version:1,id,owner,deleted:true});
    });
  }
  window.BBSimulationStore = {get,list,create,update,remove,locationOf};
}());
