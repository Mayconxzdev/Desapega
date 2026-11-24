const FIELDS=Object.freeze({title:{id:'lab-title',value:'Celular ficticio de teste'},price:{id:'lab-price',value:'123'},description:{id:'lab-description',value:'Descricao sintetica sem dados pessoais'}});
export function exportUiVisionLabMacro(skill,port=4177){
 if(skill?.platform!=='lab'||skill.status!=='reviewed'||!Array.isArray(skill.steps)||!skill.steps.length||skill.steps.length>30)throw Error('Somente habilidade revisada do laboratório.');
 if(!Number.isInteger(port)||port<1||port>65535)throw Error('Porta inválida.');
 const target='http://127.0.0.1:'+port+'/lab';
 const commands=[{Command:'open',Target:target,Value:''}];const filled=new Set();
 for(const step of skill.steps){
  const field=FIELDS[step.input];
  if(step.url!==target||step.critical||step.kind!=='fill'||!Object.hasOwn(FIELDS,step.input)||step.selector?.css!=='#'+field.id)throw Error('Passo não permitido na macro de laboratório.');
  if(filled.has(step.input))throw Error('Campo duplicado na macro.');filled.add(step.input);
  commands.push({Command:'type',Target:'id='+field.id,Value:field.value},{Command:'assertValue',Target:'id='+field.id,Value:field.value});
 }
 return {Name:'Desapega-Lab-UiVision',CreationDate:'2026-11-24',Commands:commands};
}
