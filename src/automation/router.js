/** Capability arbitration. One active writer per platform session. */
export const CAPABILITIES = Object.freeze({
  semantic: 'ready-in-browser-port',
  visual: 'planned-midscene',
  reasoning: 'planned-stagehand',
  extension: 'planned-browser-extension',
  desktop: 'planned-native-rpa',
  human: 'ready-manual-intervention',
});
export function chooseExecutor({domMatches=0,visualAmbiguity=false,securityChallenge=false,nativeDialog=false}={}) {
  if (securityChallenge) return {executor:'human',reason:'Verificação de identidade/segurança'};
  if (nativeDialog) return {executor:'desktop',reason:'Diálogo do sistema operacional',available:false};
  if (domMatches === 1) return {executor:'semantic',reason:'Localizador único e confiável',available:true};
  if (visualAmbiguity || domMatches !== 1) return {executor:'visual',reason:'Reconhecimento semântico insuficiente',available:false};
  return {executor:'human',reason:'Sem executor seguro',available:true};
}
export class SessionLock {
  #held=new Set();
  acquire(id) {
    if(this.#held.has(id)) throw new Error(`Sessão já está sendo controlada: ${id}`);
    this.#held.add(id);
    let released=false;
    return () => { if(!released) { this.#held.delete(id); released=true; } };
  }
  busy(id){return this.#held.has(id);}
}
