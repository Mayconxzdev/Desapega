import {spawn} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {companionExtensionIdentity} from './companion-identity.js';

export const COMPANION_BROWSER_SETTING='extension.browserAssignments';
export const COMPANION_SUPPORTED=Object.freeze({
  brave:Object.freeze({label:'Brave',nativeName:'Brave',extensionsPage:'brave://extensions/'}),
  chrome:Object.freeze({label:'Google Chrome',nativeName:'Chrome',extensionsPage:'chrome://extensions/'}),
  msedge:Object.freeze({label:'Microsoft Edge',nativeName:'Edge',extensionsPage:'edge://extensions/'}),
});
const MARKET_URLS=Object.freeze({
  olx:'https://www.olx.com.br/',
  facebook:'https://www.facebook.com/marketplace/',
});
export function companionBrowserChoices(inventory){
  return (inventory?.browsers||[]).filter(item=>item.detectedOnDisk&&
    Object.hasOwn(COMPANION_SUPPORTED,item.id)&&
    typeof item.executablePath==='string'&&path.isAbsolute(item.executablePath)&&
    fs.existsSync(item.executablePath))
    .map(item=>({id:item.id,label:COMPANION_SUPPORTED[item.id].label}));
}
export function companionSetupState({store,inventory,extensionDir,registrations=[]}){
  const identity=companionExtensionIdentity(extensionDir);
  const allowed=companionBrowserChoices(inventory);
  const selected=store.getSetting(COMPANION_BROWSER_SETTING,{})||{};
  const valid=id=>allowed.some(b=>b.id===id);
  const browserRegistration=Object.fromEntries(allowed.map(item=>{
    const reg=registrations.find(x=>x.browser===COMPANION_SUPPORTED[item.id].nativeName);
    return [item.id,reg?.status==='registered_valid' && reg.allowedExtensionIds?.includes(identity.id)===true];
  }));
  return {
    expectedExtensionId:identity.id,extensionDir:identity.extensionDir,
    extensionVersion:identity.version,
    detectedBrowsers:allowed,
    choices:{olx:valid(selected.olx)?selected.olx:null,
      facebook:valid(selected.facebook)?selected.facebook:null,
      autoOpen:selected.autoOpen===true},
    browserRegistration,
    installationRequiresApproval:true,
  };
}
export function validateCompanionChoice(choice,available){
  if(!choice||typeof choice!=='object'||Array.isArray(choice)||
    !available.some(x=>x.id===choice.olx)||!available.some(x=>x.id===choice.facebook)||
    typeof choice.autoOpen!=='boolean'){
    throw new Error('Selecione navegadores instalados para OLX e Facebook.');
  }
  return {olx:choice.olx,facebook:choice.facebook,autoOpen:choice.autoOpen};
}
export function registerChosenCompanion({choice,store,inventory,extensionDir,registrations=[],
  materialize,registerHost}){
  const state=companionSetupState({store,inventory,extensionDir,registrations});
  const validated=validateCompanionChoice(choice,state.detectedBrowsers);
  const targets=[...new Set([validated.olx,validated.facebook])];
  const registration=[];
  for(const target of targets){
    const nativeName=COMPANION_SUPPORTED[target].nativeName;
    const r=registerHost({browser:nativeName,extensionId:state.expectedExtensionId,
      confirmed:true,extensionDir,materialize});
    registration.push({browser:target,registered:r?.registered===true});
  }
  // Persist only after the selected browsers have received a verified host registration.
  store.setSetting(COMPANION_BROWSER_SETTING,validated);
  return {selected:validated,expectedExtensionId:state.expectedExtensionId,
    registration,installationRequiresApproval:true};
}
export function launchSelectedCompanionBrowser({browser,kind,inventory,launcher=spawn}){
  const config=COMPANION_SUPPORTED[browser];
  const allowed=['extensions','olx','facebook'];
  const target=kind==='extensions'?config?.extensionsPage:MARKET_URLS[kind];
  if(!config||!allowed.includes(kind)||!target)throw new Error('Navegador ou destino não autorizado.');
  const item=(inventory?.browsers||[]).find(x=>x.id===browser&&x.detectedOnDisk);
  if(!item?.executablePath||!path.isAbsolute(item.executablePath)||
    !fs.existsSync(item.executablePath))throw new Error('Navegador escolhido não está instalado.');
  const child=launcher(item.executablePath,[target],{detached:true,stdio:'ignore',windowsHide:false});
  child?.unref?.();
  return {browser,opened:kind,launched:true};
}
