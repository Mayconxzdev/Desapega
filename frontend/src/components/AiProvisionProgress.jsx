import React from 'react';
const messages={
    no_compatible_pinned_model:'Nenhum modelo compatível com identidade verificável foi encontrado.',
    runtime_missing:'Ollama local indisponível. O modo determinístico continua disponível.',
    runtime_consent_required:'Autorize a instalação do runtime portátil.',
    runtime_install_failed:'A preparação foi interrompida. Se houver uma parte compatível do arquivo, a próxima tentativa autorizada continuará o download.',
    runtime_integrity_failed:'O runtime anterior não passou na verificação de integridade; não foi sobrescrito.',
    runtime_start_failed:'O runtime instalado não respondeu.',
    restart_limit:'Limite de recuperação atingido. O modo determinístico permanece disponível.',
    port_occupied:'A porta do Ollama está ocupada por outro processo, que não foi alterado.',
    external_runtime_unowned:'A porta padrão responde a um serviço que o Desapega não iniciou. Ele não será usado nem alterado; a IA permanece no modo determinístico.',
    runtime_not_owned:'Não foi possível confirmar que o processo na porta pertence ao Desapega. A operação de IA foi bloqueada.',
    runtime_listener_unowned:'O processo iniciado pelo Desapega não é o dono da porta local. Nenhum modelo será enviado para esse serviço.',
    runtime_listener_unverified:'Não foi possível confirmar o proprietário da porta local. A IA local foi bloqueada.',
    unsupported_platform:'Instalação automática disponível apenas em Windows x64; runtimes locais existentes podem ser usados.',
    insufficient_memory:'Este perfil exige pelo menos 8 GB de RAM total; o modo determinístico permanece disponível.',
    official_manifest_unavailable:'Registro oficial indisponível. Nenhum modelo não verificado foi ativado.',
    official_manifest_invalid:'Manifesto inválido; nenhum modelo foi ativado.',
    digest_mismatch:'Identidade do modelo não confere. Não foi ativado.',
    digest_changed:'O modelo mudou durante a avaliação. Não foi ativado.',
    insufficient_disk:'Espaço insuficiente para o download.',
    benchmark_failed:'O modelo não passou na avaliação. Apenas modelos qualificados podem ser usados.',
    active_negotiation:'Há atendimento em andamento. Tente novamente após sua conclusão.',
    runtime_upgrade_required:'Este modelo exige uma versão mais recente do runtime local. Use uma versão compatível ou outro modelo qualificado.',
    runtime_version_unverified:'A versão do runtime não pôde ser confirmada; nenhum modelo foi ativado.',
    download_failed:'O download do modelo falhou. O modelo anterior foi preservado.',
    runtime_inventory_failed:'Não foi possível verificar o inventário após o download.',
    benchmark_execution_failed:'A avaliação do modelo não pôde ser executada.',
    runtime_or_benchmark_error:'Falha na preparação. Consulte o estado de IA local.',
    download_consent_required:'Não há modelo instalado compatível. Autorize o download se desejar continuar.'
  };
export function aiProvisionMessage(reason){return messages[reason]||'Preparação não concluída. A IA não foi qualificada nesta tentativa.';}
const phases={manifest:'Consultando manifesto do modelo…',downloading:'Baixando camada do modelo…',verifying:'Verificando integridade…',finalizing:'Finalizando instalação…',benchmark:'Avaliando qualidade e desempenho…'};
function Transfer({total,completed,label}){
 if(!Number.isSafeInteger(total)||total<=0||!Number.isSafeInteger(completed)||completed<0||completed>total)return null;
 return <div><progress aria-label={label} max={total} value={completed}/><div>{Math.floor(completed/1048576)} / {Math.ceil(total/1048576)} MiB — {label}</div></div>;
}
export function AiProvisionProgress({status}){
 const runtime=status?.runtime,progress=status?.progress;
 const phase=runtime?.state==='downloading'?'Baixando runtime oficial…':runtime?.state==='extracting'?'Verificando e extraindo o runtime…':phases[progress?.phase]||'Verificando componentes…';
 return <div role="status" aria-live="polite" className="muted" style={{fontSize:12}}>
  {phase}
  {runtime?.state==='downloading'&&<Transfer total={runtime.download?.total} completed={runtime.download?.bytes} label="Runtime"/>}
  {progress?.phase==='downloading'&&<Transfer total={progress.total} completed={progress.completed} label="Camada atual do modelo"/>}
 </div>;
}
