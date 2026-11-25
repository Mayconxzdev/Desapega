const KEY='integrations.lab.controls.v1';
const FLAGS=Object.freeze(['externalObserversEnabled','localMcpEnabled','flauiEnabled']);

export function loadLabControls(config,store){
 const saved=store.getSetting(KEY,null);
 for(const flag of FLAGS)if(typeof saved?.[flag]==='boolean')config[flag]=saved[flag];
 return Object.fromEntries(FLAGS.map(flag=>[flag,config[flag]===true]));
}
export function updateLabControls({config,store,engine,localMcp},requested){
 if(!requested||typeof requested!=='object'||Array.isArray(requested)||Object.keys(requested).length!==FLAGS.length||FLAGS.some(flag=>typeof requested[flag]!=='boolean')||Object.keys(requested).some(flag=>!FLAGS.includes(flag)))throw Error('Configuração de laboratório inválida.');
 if(engine?.optionalObservers?.active||engine?.agentBrowserObserver?.active||engine?.nativeFileDialog?.busy||localMcp?.busy)throw Error('Aguarde o teste em andamento.');
 const next=Object.fromEntries(FLAGS.map(flag=>[flag,requested[flag]]));
 store.setSetting(KEY,next);
 Object.assign(config,next);
 if(engine?.optionalObservers)engine.optionalObservers.enabled=next.externalObserversEnabled;
 if(engine?.agentBrowserObserver)engine.agentBrowserObserver.enabled=next.externalObserversEnabled;
 if(localMcp)localMcp.enabled=next.localMcpEnabled;
 return next;
}
export function createSyntheticLabSkill(store,port){
 if(!Number.isInteger(port)||port<1||port>65535)throw Error('Porta inválida.');
 const url='http://127.0.0.1:'+port+'/lab';
 const steps=['title','price','description'].map(input=>({kind:'fill',input,template:'{{'+input+'}}',selector:{css:'#lab-'+input},url,critical:false}));
 return store.transaction(()=>{const run=store.createTeachRun('lab','publish');return store.finishTeachRun(run.id,steps);});
}
