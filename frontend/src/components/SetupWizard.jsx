import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { api } from '../api.js';
import { StatusBadge } from './StatusBadge.jsx';
import { AiProvisionProgress, aiProvisionMessage } from './AiProvisionProgress.jsx';
import { FreeCloudConnect } from './FreeCloudConnect.jsx';

const STEPS = [
  { id: 'A', title: 'Diagnóstico', icon: Cpu },
  { id: 'B', title: 'Preparação', icon: Wrench },
  { id: 'C', title: 'OLX', icon: ShoppingBag },
  { id: 'D', title: 'Facebook', icon: ShoppingBag },
  { id: 'E', title: 'Canal no celular', icon: MessageSquare },
  { id: 'F', title: 'Regras', icon: ShieldCheck },
  { id: 'G', title: 'Conclusão', icon: Sparkles },
];

const DEFAULT_RULES = {
  paymentMethods: ['Pix', 'Dinheiro'],
  publicMeetingOnly: true,
  noTradeIns: true,
  noPaidBoosts: true,
  noResidentialAddress: true,
  neverInventSpecs: true,
  requireApprovalForDiscountsAndClosing: true,
  autoReplyEnabled: true,
  meetingNeighborhood: '',
};

/**
 * Converte erros técnicos em explicações claras em Português do Brasil,
 * preservando o erro bruto para a seção expansível "Detalhes técnicos".
 */
function translateError(raw) {
  const text = String(raw || '').trim();
  if (!text) return { friendly: '', raw: '' };
  const lower = text.toLowerCase();

  if (lower.includes('err_name_not_resolved') || lower.includes('enotfound')) {
    return {
      friendly:
        'Não foi possível acessar o site por falha de DNS ou internet. Verifique sua conexão, DNS do Windows ou VPN.',
      raw: text,
    };
  }
  if (lower.includes('connection closed')) {
    return {
      friendly:
        'A conexão com o WhatsApp foi encerrada antes de concluir o pareamento. Aguarde alguns segundos e tente novamente.',
      raw: text,
    };
  }
  if (lower.includes('dpapi')) {
    return {
      friendly:
        'Não foi possível salvar a sessão de forma segura no cofre do Windows (DPAPI). Execute o diagnóstico e tente novamente.',
      raw: text,
    };
  }
  if (lower.includes('timeout') || lower.includes('timed out')) {
    return {
      friendly:
        'O tempo limite foi atingido antes da conclusão da etapa. Você pode tentar novamente.',
      raw: text,
    };
  }
  if (lower.includes('captcha') || lower.includes('2fa')) {
    return {
      friendly:
        'A plataforma solicitou verificação humana (CAPTCHA ou 2FA). Conclua manualmente na janela aberta.',
      raw: text,
    };
  }
  return { friendly: text, raw: text };
}

function accountConnectionState(response) {
  const attempt = response?.result ?? response;
  if (attempt?.blocked || attempt?.externalImpediment) return 'impedimento_externo';
  if (response?.account?.status === 'connected' && response.account.hasSession) return 'conectado';
  if (['auth_timeout', 'not_authenticated', 'not_connected', 'session_expired', 'window_closed_by_user'].includes(attempt?.status)) {
    return 'login_pendente';
  }
  if (/dns|network|err_name_not_resolved|enotfound/i.test(attempt?.diagnosis || attempt?.message || '')) {
    return 'impedimento_externo';
  }
  return 'falha_recuperavel';
}

function normalizeChecks(checks) {
  if (Array.isArray(checks)) return checks;
  if (checks && typeof checks === 'object') {
    return Object.entries(checks).map(([id, val]) => ({
      id,
      name: val?.name || id,
      status: val?.status || (val?.ok ? 'ok' : 'falha'),
      detail: val?.detail || val?.message || '',
      ...val,
    }));
  }
  return [];
}

function isCheckOk(status) {
  const s = String(status || '').toLowerCase();
  return s === 'ok' || s === 'pronto' || s === 'ready' || s === 'done' || s === 'connected';
}

function isCheckWarning(status) {
  const s = String(status || '').toLowerCase();
  return s === 'warning' || s === 'parcial' || s === 'homologacao_real' || s === 'pending';
}

export function SetupWizard({ onFinished, initialRules, initialStep = 'A' }) {
  const [stepIndex, setStepIndex] = useState(() => Math.max(0, STEPS.findIndex(item => item.id === initialStep)));
  const [diag, setDiag] = useState(null);
  const [diagState, setDiagState] = useState('nao_iniciado');

  const [prepState, setPrepState] = useState('nao_iniciado');
  const [prepDetail, setPrepDetail] = useState(null);
  const [readiness,setReadiness]=useState(null);
  const [provisionBusy, setProvisionBusy] = useState(false);
  const [aiConsent,setAiConsent]=useState(false);
  const [aiVision,setAiVision]=useState(false);
  const [aiBusy,setAiBusy]=useState(false);
  const [aiResult,setAiResult]=useState(null);
  const [aiStatus,setAiStatus]=useState(null);
  const aiRequestRef=useRef(false);
  const aiPreparing=aiBusy||Boolean(aiStatus?.active||aiStatus?.runtime?.installing);
  useEffect(()=>{
    let disposed=false,timer;
    const refresh=async()=>{
      let pending=aiBusy;
      try{
        const status=await api.aiProvisionStatus();
        if(disposed)return;
        setAiStatus(status);pending=pending||Boolean(status?.active||status?.runtime?.installing);
        if(!pending&&status.last)setAiResult(status.last);
      }catch{}
      if(!disposed&&pending)timer=setTimeout(refresh,2000);
    };
    void refresh();return ()=>{disposed=true;clearTimeout(timer);};
  },[aiBusy]);

  const [accounts, setAccounts] = useState([]);
  const [platformStates, setPlatformStates] = useState({
    olx: 'nao_iniciado',
    facebook: 'nao_iniciado',
  });
  const [platformDetails, setPlatformDetails] = useState({
    olx: null,
    facebook: null,
  });
  const [browserInventory, setBrowserInventory] = useState(null);
  const [selectedBrowsers, setSelectedBrowsers] = useState({
    olx: '',
    facebook: '',
  });

  const [waStatus, setWaStatus] = useState(null);
  const [waLinkedPhone, setWaLinkedPhone] = useState('');
  const [waSellerPhone, setWaSellerPhone] = useState('');
  const [waDedicatedMode, setWaDedicatedMode] = useState(false);
  const [waPairCode, setWaPairCode] = useState('');
  const [waTestMsg, setWaTestMsg] = useState('Teste de conexão do Desapega: tudo pronto por aqui!');
  const [waBusy, setWaBusy] = useState(false);
  const [waIgnored, setWaIgnored] = useState(false);
  const [waQrSecondsLeft, setWaQrSecondsLeft] = useState(null);

  const [tgToken, setTgToken] = useState('');
  const [tgChatId, setTgChatId] = useState('');
  const [tgStatus, setTgStatus] = useState(null);

  const [rules, setRules] = useState({ ...DEFAULT_RULES, ...(initialRules || {}) });
  const [rulesConfirmed, setRulesConfirmed] = useState(false);
  const [errorObj, setErrorObj] = useState(null);
  const [info, setInfo] = useState('');
  const [finishing, setFinishing] = useState(false);
  const [ownerAuthorized,setOwnerAuthorized]=useState(false);
  const [activatingCommerce,setActivatingCommerce]=useState(false);
  const [activationResult,setActivationResult]=useState(null);

  const pollTimerRef = useRef(null);
  const autoPrepRef = useRef(false);
  const preparationRef = useRef(false);
  const currentStep = STEPS[stepIndex];

  function setError(raw) {
    if (!raw) {
      setErrorObj(null);
      return;
    }
    setErrorObj(translateError(raw));
  }

  async function loadDiagnostics(runFresh = false) {
    setDiagState('verificando');
    setError('');
    try {
      const data = runFresh ? await api.runDiagnostics() : await api.getDiagnostics();
      setDiag(data);
      const local = normalizeChecks(data?.checks).filter(c=>c.id !== 'live_publishing_gate');
      const s = data?.status === 'indisponivel' ? 'indisponivel' : local.length && local.every(c=>isCheckOk(c.status)) ? 'pronto' : String(data?.status || '').toLowerCase();
      if (s === 'pronto') setDiagState('pronto');
      else if (s === 'indisponivel') setDiagState('indisponivel');
      else setDiagState('parcial');
    } catch (e) {
      setDiagState('falha');
      setError(e.message);
    }
  }

  async function loadAccounts() {
    try {
      const list = await api.listAccounts();
      const arr = Array.isArray(list) ? list : list?.accounts || [];
      setAccounts(arr);
      setPlatformStates((prev) => {
        const next = { ...prev };
        for (const plat of ['olx', 'facebook']) {
          const found = arr.find((a) => a.platform === plat);
          if (found?.status === 'connected' && found.hasSession) next[plat] = 'conectado';
          else if(next[plat]==='conectado') next[plat]='login_pendente';
        }
        return next;
      });
    } catch {
      // ignora erro inicial
    }
  }

  async function loadWhatsApp() {
    try {
      const st = await api.whatsappStatus();
      setWaStatus(st);
      if (st?.linkedAccountPhone !== undefined && st?.linkedAccountPhone !== null && !waLinkedPhone) {
        setWaLinkedPhone(String(st.linkedAccountPhone));
      }
      const sellerVal = st?.authorizedSellerPhone ?? st?.sellerPhone;
      if (sellerVal !== undefined && sellerVal !== null && !waSellerPhone) {
        setWaSellerPhone(String(sellerVal));
      }
      if (st?.dedicatedMode !== undefined) {
        setWaDedicatedMode(Boolean(st.dedicatedMode));
      }
      setWaPairCode(st?.pairingCode ? String(st.pairingCode) : '');
      if (currentStep.id !== 'E') return st;
      if (st?.status === 'connected') {
        setError('');
        setInfo(prev=>/Aguardando leitura|Reconectando/.test(prev) ? 'WhatsApp conectado com sucesso.' : prev);
      } else if (st?.status === 'connecting' && st?.disconnectReason === 'restartRequired') {
        setError('');
        setInfo('Pareamento recebido. Reconectando WhatsApp automaticamente.');
      } else if (st?.lastError && ['error','logged_out','disconnected'].includes(st.status)) setError(st.lastError);
      return st;
    } catch {
      // ignora
    }
  }

  useEffect(() => {
    loadDiagnostics(false);
    loadAccounts();
    loadWhatsApp();
    return () => {
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    };
  }, []);

  // Polling de 1.5s para WhatsApp enquanto estiver conectando / aguardando QR ou pareamento
  useEffect(() => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    const status = String(waStatus?.status || '').toLowerCase();
    if (currentStep.id === 'E' && ['connecting','qr_ready','pairing_ready','disconnected'].includes(status)) {
      pollTimerRef.current = setInterval(() => {
        loadWhatsApp();
      }, 1500);
    }
    return () => {
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, [waStatus?.status, currentStep.id]);

  useEffect(() => {
    if (currentStep.id !== 'E') return;
    void loadWhatsApp();
    let current = true;
    api.telegramStatus().then(status => { if (current) setTgStatus(status); }).catch(() => {});
    return () => { current = false; };
  }, [currentStep.id]);

  // Contador regressivo de expiração do QR Code
  useEffect(() => {
    if (!waStatus?.qrExpiresAt) {
      setWaQrSecondsLeft(null);
      return;
    }
    const updateCountdown = () => {
      const diff = Math.max(0, Math.ceil((new Date(waStatus.qrExpiresAt).getTime() - Date.now()) / 1000));
      setWaQrSecondsLeft(diff);
    };
    updateCountdown();
    const t = setInterval(updateCountdown, 1000);
    return () => clearInterval(t);
  }, [waStatus?.qrExpiresAt]);

  const diagChecks = useMemo(() => normalizeChecks(diag?.checks), [diag]);
  const localChecks = useMemo(()=>diagChecks.filter(c=>c.id !== 'live_publishing_gate'),[diagChecks]);
  const hasFailedCheck = localChecks.some((c) => !isCheckOk(c.status) && !isCheckWarning(c.status));
  const hasWarningCheck = localChecks.some((c) => isCheckWarning(c.status));

  const prepPct = useMemo(() => {
    if (!localChecks.length) return 0;
    const okCount = localChecks.filter((c) => isCheckOk(c.status)).length;
    const warnCount = localChecks.filter((c) => isCheckWarning(c.status)).length;
    return Math.round(((okCount + warnCount * 0.5) / localChecks.length) * 100);
  }, [localChecks]);

  async function loadBrowsers(platform = '') {
    try {
      const inv = await api.listBrowsers(platform);
      setBrowserInventory(inv);
    } catch {
      // Opcional: inventário de navegadores não bloqueia o wizard.
    }
  }

  useEffect(() => {
    if (currentStep.id === 'B') void loadBrowsers();
    else if (currentStep.id === 'C') void loadBrowsers('olx');
    else if (currentStep.id === 'D') void loadBrowsers('facebook');
  }, [currentStep.id]);

  // Automatic preparation on the first visit; retry remains available if it fails.
  useEffect(() => {
    if (currentStep.id === 'B' && !autoPrepRef.current) {
      autoPrepRef.current = true;
      void runPreparation();
    }
  }, [currentStep.id]);

  useEffect(()=>{if(currentStep.id==='G'){let active=true;api.getSetupReadiness().then(r=>{if(active)setReadiness(r);}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};}},[currentStep.id,rulesConfirmed]);

  async function runPreparation() {
    if (preparationRef.current) return;
    preparationRef.current = true;
    setPrepState('preparando');
    setError('');
    setInfo('');
    try {
      const prov = await api.runProvision();
      setPrepDetail(prov);
      const fresh = await api.runDiagnostics();
      setDiag(fresh);

      const checks = normalizeChecks(fresh?.checks).filter(c=>c.id !== 'live_publishing_gate');
      setDiagState(fresh?.status === 'indisponivel' ? 'indisponivel' : checks.length && checks.every(c=>isCheckOk(c.status)) ? 'pronto' : 'parcial');
      const anyFail = checks.some((c) => !isCheckOk(c.status) && !isCheckWarning(c.status));
      const anyWarn = checks.some((c) => isCheckWarning(c.status));

      if (anyFail || ['falha','indisponivel'].includes(prov?.overallState)) {
        setPrepState('falha');
        setInfo('Alguns componentes obrigatórios falharam na verificação.');
      } else if (anyWarn || prov?.overallState !== 'pronto') {
        setPrepState('parcial');
        setInfo('Ambiente preparado parcialmente. Revise os itens com atenção.');
      } else {
        setPrepState('pronto');
        setInfo('Todos os componentes locais foram preparados com sucesso.');
      }
    } catch (e) {
      setPrepState('falha');
      setError(e.message);
    } finally {
      preparationRef.current = false;
    }
  }

  async function handleProvisionBrowser(forceChromium = false) {
    setProvisionBusy(true);
    setError('');
    try {
      const res = await api.provisionBrowser(forceChromium ? { forceChromium: true } : {});
      setPrepDetail(res);
      if (res?.browsers) setBrowserInventory(res.browsers);
      else await loadBrowsers();
      await loadDiagnostics(true);
      setInfo(res?.message || 'Navegador oficial verificado/provisionado.');
    } catch (e) {
      setError(e.message);
    } finally {
      setProvisionBusy(false);
    }
  }

  async function handlePlatformAttempt(platform, request, { interactive = false } = {}) {
    setPlatformStates(p => ({ ...p, [platform]: interactive ? 'abrindo_navegador' : 'verificando_sessao' }));
    setPlatformDetails(p => ({ ...p, [platform]: null }));
    setError('');
    setInfo('');
    const timer = interactive ? setTimeout(() => {
      setPlatformStates(p => p[platform] === 'abrindo_navegador' ? { ...p, [platform]: 'aguardando_usuario' } : p);
    }, 900) : null;
    try {
      const response = await request();
      clearTimeout(timer);
      setPlatformDetails(p => ({ ...p, [platform]: response }));
      if (response?.browserInventory) setBrowserInventory(response.browserInventory);
      await loadAccounts();
      const state = accountConnectionState(response);
      setPlatformStates(p => ({ ...p, [platform]: state }));
      const message = response?.error || response?.message;
      if (state === 'conectado') setInfo(message || 'Sessão verificada e salva.');
      else setError(message || 'A conta ainda não tem uma sessão verificada.');
    } catch (error) {
      setPlatformStates(p => ({ ...p, [platform]: accountConnectionState(error) }));
      setError(error.message);
    } finally {
      clearTimeout(timer);
    }
  }

  function handleConnectPlatform(platform, overrideBrowser = null) {
    const chosen = overrideBrowser !== null ? overrideBrowser : (selectedBrowsers[platform] || '');
    if (overrideBrowser !== null) {
      setSelectedBrowsers((prev) => ({ ...prev, [platform]: overrideBrowser }));
    }
    return handlePlatformAttempt(platform, () => api.connectAccount(platform, chosen ? { preferredBrowser: chosen } : {}), { interactive: true });
  }

  function handleCheckPlatform(platform) {
    return handlePlatformAttempt(platform, () => api.checkAccount(platform));
  }

  function handleFinishLoginPlatform(platform) {
    return handlePlatformAttempt(platform, () => api.finishLoginAccount(platform));
  }

  function handleIgnorePlatform(platform) {
    setPlatformStates((p) => ({ ...p, [platform]: 'ignorado' }));
    setError('');
    setInfo(
      `${platform === 'olx' ? 'OLX' : 'Facebook Marketplace'} marcado como ignorado por enquanto. Você pode conectar depois em Configurações.`
    );
  }

  async function handleWaConnect(mode) {
    setWaBusy(true);
    setWaIgnored(false);
    setError('');
    setInfo('');
    try {
      const seller = String(waSellerPhone ?? '').trim();
      const linked = waDedicatedMode ? String(waLinkedPhone ?? '').trim() : seller;
      if (mode === 'pair') {
        const targetPhone = linked || seller;
        if (!targetPhone) {
          throw new Error('Informe o número do WhatsApp com DDI e DDD (ex: 5511999999999).');
        }
        const res = await api.whatsappPair({
          phoneNumber: targetPhone,
          linkedAccountPhone: linked,
          authorizedSellerPhone: seller || targetPhone,
          dedicatedMode: waDedicatedMode,
        });
        if (res?.pairingCode) setWaPairCode(res.pairingCode);
      } else {
        await api.whatsappConnect({
          linkedAccountPhone: linked,
          authorizedSellerPhone: seller,
          dedicatedMode: waDedicatedMode,
        });
      }
      const status = await loadWhatsApp();
      if (status?.status === 'connected') setInfo('WhatsApp conectado com sucesso.');
      else if (status?.status === 'connecting' && status?.disconnectReason === 'restartRequired') setInfo('Pareamento recebido. Reconectando WhatsApp automaticamente.');
      else if (['qr_ready','pairing_ready','connecting'].includes(status?.status)) setInfo('Aguardando leitura do QR Code ou confirmação do código de pareamento.');
    } catch (e) {
      setError(e.message);
    } finally {
      setWaBusy(false);
    }
  }

  async function handleWaRepair() {
    if (!window.confirm('O Desapega vai gerar um backup local, preservar uma cópia cifrada dos dados de autenticação e desconectar o pareamento antigo. Você precisará escanear um novo QR Code. Continuar?')) return;
    setWaBusy(true);
    setError('');
    setInfo('');
    try {
      const result = await api.whatsappRepairSession();
      setWaStatus(result.status);
      setWaPairCode('');
      if (result.pairingStarted) {
        setInfo('Backup local verificado (' + result.backup.sha256 + '). Escaneie o QR Code com o WhatsApp do titular.');
      } else {
        setInfo('Backup local verificado (' + result.backup.sha256 + '). O QR não abriu; clique em Gerar QR Code para tentar novamente.');
      }
    } catch (error) {
      setError(error.message || 'O reparo do WhatsApp não foi concluído.');
      await loadWhatsApp();
    } finally {
      setWaBusy(false);
    }
  }

  async function handleWaTest() {
    setWaBusy(true);
    setError('');
    try {
      await api.whatsappTest({
        phoneNumber: String(waSellerPhone ?? '').trim() || String(waLinkedPhone ?? '').trim(),
        text: waTestMsg,
      });
      setInfo('Mensagem de teste enviada. Para conferir se o Desapega recebe comandos, envie “Desapega, testar conexão” pelo WhatsApp.');
    } catch (e) {
      setError(e.message);
    } finally {
      setWaBusy(false);
    }
  }

  async function handlePrepareAI({automatic=false}={}){
    if(aiRequestRef.current||aiPreparing)return;
    aiRequestRef.current=true;
    if(!automatic)setError('');setAiResult(null);setAiStatus(null);setAiBusy(true);
    try{const result=await api.aiProvision({allowDownload:!automatic&&aiConsent,allowRuntimeInstall:!automatic&&aiConsent,requireVision:aiVision});setAiResult(result);if(!automatic)setInfo(result.state==='ready'?'Modelo local verificado e preparado.':'IA local ainda não aprovada. O modo determinístico continua disponível.');}
    catch(e){if(!automatic)setError(e.message);else setAiResult({state:'failed',reason:'Falha ao verificar IA local.'});}finally{aiRequestRef.current=false;setAiStatus(null);setAiBusy(false);}
  }

  async function handleSaveTelegram() {
    setError('');
    try {
      const status=await api.telegramConfig({
        botToken: tgToken.trim(),
        allowedChatIds: tgChatId.trim() ? [tgChatId.trim()] : [],
        enabled: Boolean(tgToken.trim()),
      });
      setTgStatus(status);
      setTgToken('');
      setInfo(status.running?'Envie “Desapega, testar conexão” no chat privado com o bot.':'Configuração salva, mas a conexão do Telegram ainda não foi confirmada.');
    } catch (e) {
      setError(e.message);
    }
  }

  async function handleConfirmRules() {
    setError('');
    try {
      await api.saveSetupRules(rules);
      setRulesConfirmed(true);
      setInfo('Regras comerciais confirmadas e salvas.');
    } catch (e) {
      setError(e.message);
    }
  }

  async function handleActivateCommerce() {
    if(activatingCommerce||!ownerAuthorized||!rulesConfirmed)return;
    setActivatingCommerce(true);setError('');setInfo('');
    try{
      const connected=accounts.filter(a=>['olx','facebook'].includes(a.platform)&&a.status==='connected'&&a.hasSession).map(a=>a.platform);
      if(!connected.length)throw Error('Conecte e verifique uma conta de venda antes de ativar.');
      const result=await api.setLiveMode({enabled:true,confirmOwnerAuthorization:true,platforms:connected});
      const approved=result.authorizedPlatforms||[];
      if(!approved.length||!result.livePublishingEnabled)throw Error('Nenhuma operação externa foi autorizada. Confira a sessão.');
      setActivationResult({platforms:approved,expiresAt:result.expiresAt});
      setReadiness(await api.getSetupReadiness());
      setInfo('Operação comercial ativada para '+approved.map(id=>id==='facebook'?'Facebook':'OLX').join(' e ')+'.');
    }catch(error){setError(error.message);}finally{setActivatingCommerce(false);}
  }

  async function handleFinishWizard() {
    if (finishing) return;
    setFinishing(true);
    setError('');
    try {
      await api.completeSetup({ rules });
      onFinished();
    } catch (e) {
      setError(e.message);
    } finally {
      setFinishing(false);
    }
  }

  const olxAcc = accounts.find((a) => a.platform === 'olx');
  const fbAcc = accounts.find((a) => a.platform === 'facebook');
  const waConnected = waStatus?.status === 'connected';
  const tgConnected = tgStatus?.enabled && tgStatus?.running && tgStatus?.allowedChatIds?.length > 0;
  const qrSrc = waStatus?.qrCodeDataUrl || waStatus?.qrDataUrl || '';

  // Estado visual de cada pill do topo (NUNCA marca 'ignorado' como 'done' verde!)
  function getStepPillClass(stepId, idx) {
    if (idx === stepIndex) return 'active';
    if (stepId === 'A') {
      if (diagState === 'pronto') return 'done';
      if (diagState === 'parcial') return 'partial';
      if (diagState === 'falha' || diagState === 'indisponivel') return 'failed';
    }
    if (stepId === 'B') {
      if (prepState === 'pronto') return 'done';
      if (prepState === 'parcial') return 'partial';
      if (prepState === 'falha') return 'failed';
    }
    if (stepId === 'C') {
      if (platformStates.olx === 'conectado') return 'done';
      if (platformStates.olx === 'ignorado') return 'skipped';
      if (platformStates.olx === 'falha_recuperavel' || platformStates.olx === 'impedimento_externo') return 'failed';
    }
    if (stepId === 'D') {
      if (platformStates.facebook === 'conectado') return 'done';
      if (platformStates.facebook === 'ignorado') return 'skipped';
      if (platformStates.facebook === 'falha_recuperavel' || platformStates.facebook === 'impedimento_externo') return 'failed';
    }
    if (stepId === 'E') {
      if (waConnected || tgConnected) return 'done';
      if (waIgnored) return 'skipped';
      if (waStatus?.status === 'qr_ready' || waStatus?.status === 'connecting') return 'pending';
    }
    if (stepId === 'F' && rulesConfirmed) return 'done';
    return '';
  }

  const cpuInfo = diag?.system?.cpu;
  const cpuLabel =
    typeof cpuInfo === 'string'
      ? cpuInfo
      : cpuInfo?.model
      ? `${cpuInfo.model} (${cpuInfo.physicalCores || cpuInfo.cores || '?'} físicos / ${cpuInfo.logicalCores || cpuInfo.cores || '?'} lógicos)`
      : '—';

  const memInfo = diag?.system?.memory;
  const memLabel = memInfo
    ? `${memInfo.freeGb ?? '—'} GB livres / ${memInfo.totalGb ?? '—'} GB`
    : '—';

  const diskFreeGb = diag?.system?.disk?.freeGb;
  const diskLabel = diskFreeGb !== undefined && diskFreeGb !== null ? `${diskFreeGb} GB` : '—';

  return (
    <div className="wizard-backdrop">
      <div className="wizard-shell">
        <div className="wizard-header">
          <div>
            <div style={{ fontSize: 17, fontWeight: 700 }}>Configuração Inicial do Desapega</div>
            <div style={{ fontSize: 12, color: '#94a3b8' }}>
              Assistente guiado para diagnóstico, contas e regras de segurança.
            </div>
          </div>
          {diag?.status && <StatusBadge status={diag.status} />}
        </div>

        <div className="wizard-steps">
          {STEPS.map((st, idx) => (
            <button
              key={st.id}
              type="button"
              onClick={() => setStepIndex(idx)}
              className={`wizard-step-pill ${getStepPillClass(st.id, idx)}`}
            >
              <span>Etapa {st.id}</span>
              <span>{st.title}</span>
            </button>
          ))}
        </div>

        <div className="wizard-body stack">
          {errorObj?.friendly && (
            <div className="alert alert-danger stack" style={{ gap: 8 }}>
              <div>{errorObj.friendly}</div>
              {errorObj.raw && errorObj.raw !== errorObj.friendly && (
                <details className="tech-details">
                  <summary>Detalhes técnicos</summary>
                  <pre>{errorObj.raw}</pre>
                </details>
              )}
            </div>
          )}
          {info && <div className="alert alert-info">{info}</div>}

          {currentStep.id === 'A' && (
            <div className="stack">
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <div>
                  <h3 style={{ margin: 0 }}>Etapa A — Diagnóstico Automático</h3>
                  <p className="muted" style={{ margin: '4px 0 0' }}>
                    Sistema, hardware, disco, navegadores, WebView2, IA local e permissões.
                  </p>
                </div>
                <div className="row">
                  <StatusBadge status={diagState} />
                  <button className="btn" onClick={() => loadDiagnostics(true)} disabled={diagState === 'verificando'}>
                    <RefreshCw size={15} /> {diagState === 'verificando' ? 'Verificando...' : 'Reexecutar'}
                  </button>
                </div>
              </div>

              {diag ? (
                <div className="grid-2">
                  <div className="card stack" style={{ gap: 8 }}>
                    <div className="card-title">Hardware e Sistema</div>
                    <div style={{ fontSize: 13 }}>
                      <div><strong>Sistema:</strong> {diag.system?.platform || 'win32'} ({diag.system?.arch || 'x64'})</div>
                      <div><strong>CPU:</strong> {cpuLabel}</div>
                      <div><strong>Memória RAM:</strong> {memLabel}</div>
                      <div><strong>Disco livre:</strong> {diskLabel}</div>
                    </div>
                  </div>
                  <div className="card stack" style={{ gap: 8 }}>
                    <div className="card-title">Verificações ({diagChecks.length})</div>
                    {diagChecks.length === 0 ? (
                      <div className="muted">Nenhuma verificação retornada.</div>
                    ) : (
                      diagChecks.map((c) => (
                        <div key={c.id || c.name} className="row" style={{ justifyContent: 'space-between', fontSize: 13 }}>
                          <span>{c.name || c.id}</span>
                          <StatusBadge status={c.status} />
                        </div>
                      ))
                    )}
                  </div>
                </div>
              ) : (
                <div className="card">Carregando diagnóstico...</div>
              )}
            </div>
          )}

          {currentStep.id === 'B' && (
            <div className="stack">
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <div>
                  <h3 style={{ margin: 0 }}>Etapa B — Preparação do Ambiente</h3>
                  <p className="muted" style={{ margin: '4px 0 0' }}>
                    Prepara banco SQLite, fila, cofres de sessão, navegador e logs locais.
                  </p>
                </div>
                <div className="row">
                  <StatusBadge status={prepState} />
                  <button className="btn btn-primary" onClick={runPreparation} disabled={prepState === 'preparando'}>
                    {prepState === 'preparando' ? 'Preparando...' : 'Preparar ambiente'}
                  </button>
                  <button className="btn" onClick={handleProvisionBrowser} disabled={provisionBusy}>
                    {provisionBusy ? 'Verificando navegador...' : 'Provisionar navegador'}
                  </button>
                </div>
              </div>

              <div className="progress-track">
                <div
                  className="progress-fill"
                  style={{
                    width: `${prepPct}%`,
                    background: hasFailedCheck ? 'var(--danger)' : hasWarningCheck ? '#f59e0b' : 'var(--primary)',
                  }}
                />
              </div>

              <div className="stack" style={{ gap: 8 }}>
                {diagChecks.map((item) => (
                  <div
                    key={item.id || item.name}
                    className="card"
                    style={{ padding: '10px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}
                  >
                    <div>
                      <strong>{item.name || item.id}</strong>
                      {item.detail && <div className="muted" style={{ fontSize: 12 }}>{item.detail}</div>}
                    </div>
                    <StatusBadge status={item.status} />
                  </div>
                ))}
              </div>

              <details className="card stack">
                <summary>IA na nuvem (opcional)</summary>
                <FreeCloudConnect />
              </details>
              <details className="card stack" aria-label="IA local opcional">
                <summary>Alternativa local (avançado e opcional)</summary>
                <strong>Preparação inteligente do modelo local (opcional)</strong>
                <p className="muted">O Desapega procura automaticamente um modelo local utilizável. Se for necessário baixar, autorize abaixo. O modelo só é ativado após os testes. Sem modelo, os comandos comerciais determinísticos continuam disponíveis.</p>
                <label className="row"><input type="checkbox" checked={aiConsent} onChange={e=>setAiConsent(e.target.checked)} disabled={aiPreparing}/> Autorizo baixar o runtime e um modelo compatível, se necessário.</label>
                <label className="row"><input type="checkbox" checked={aiVision} onChange={e=>setAiVision(e.target.checked)} disabled={aiPreparing}/> Priorizar modelo com capacidade visual, se o computador suportar.</label>
                <button className="btn" disabled={aiPreparing||prepState==='preparando'} onClick={()=>handlePrepareAI()}>{aiPreparing?'Verificando e preparando IA...':'Verificar e preparar IA local'}</button>
                {aiPreparing&&<AiProvisionProgress status={aiStatus}/>}
                {!aiPreparing&&aiResult&&<div className="muted" role="status">{aiResult.state==='ready'?'Modelo verificado: '+(aiResult.tag||aiResult.modelId||'local'):aiProvisionMessage(aiResult.reason)}</div>}
              </details>
              {prepDetail && (
                <details className="tech-details">
                  <summary>Detalhes técnicos do provisionamento</summary>
                  <pre>{JSON.stringify(prepDetail, null, 2)}</pre>
                </details>
              )}
            </div>
          )}

          {(currentStep.id === 'C' || currentStep.id === 'D') && (() => {
            const plat = currentStep.id === 'C' ? 'olx' : 'facebook';
            const title = plat === 'olx' ? 'Etapa C — Conectar minha OLX' : 'Etapa D — Conectar meu Facebook Marketplace';
            const acc = plat === 'olx' ? olxAcc : fbAcc;
            const st = platformStates[plat];
            const busy = st === 'abrindo_navegador' || st === 'aguardando_usuario' || st === 'verificando_sessao';
            const accessBlocked = st === 'impedimento_externo';
            const detail = platformDetails[plat];

            return (
              <div className="stack">
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <h3 style={{ margin: 0 }}>{title}</h3>
                  <StatusBadge status={st} />
                </div>
                <p className="muted" style={{ margin: 0 }}>
                  Abrimos uma janela dedicada do navegador para você entrar manualmente na sua conta.
                  Nunca pedimos nem salvamos sua senha em texto puro. Ao concluir o login na janela,
                  clique em <strong>Terminei o login</strong> (fechar a janela manualmente apenas encerra a tentativa sem comprovar acesso).
                </p>
                {accessBlocked && <div className="alert alert-info" role="status">
                  Confira o login no site oficial, no navegador que você usa normalmente. Se a recusa continuar, procure o suporte da plataforma. Depois de resolver, volte para conectar e verificar a conta.
                </div>}
                <div className="card stack">
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <div>
                      <strong>Conta {plat === 'olx' ? 'OLX Brasil' : 'Facebook Marketplace'}</strong>
                      <div className="muted" style={{ fontSize: 12 }}>
                        {acc?.accountLabel || (acc?.hasSession ? (acc.status === 'connected' ? 'Sessão salva e verificada' : 'Sessão salva; verificação pendente') : acc?.status === 'connected' ? 'Conexão informada; armazenamento não confirmado' : 'Nenhuma sessão autenticada salva ainda')}
                      </div>
                    </div>
                    <StatusBadge status={st} />
                  </div>
                  {!accessBlocked && <details>
                    <summary>Escolher navegador</summary>
                    <div className="row" style={{ alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <label className="muted" style={{ fontSize: 12 }} htmlFor={`browser-select-${plat}`}>
                      Navegador para esta conta:
                    </label>
                    <select
                      id={`browser-select-${plat}`}
                      value={selectedBrowsers[plat] || ''}
                      disabled={busy}
                      onChange={(e) => setSelectedBrowsers((prev) => ({ ...prev, [plat]: e.target.value }))}
                      style={{ maxWidth: 280 }}
                    >
                      <option value="">Automático (Chrome / Edge / Chromium embutido)</option>
                      {(browserInventory?.browsers || [])
                        .filter((b) => b.detectedOnDisk)
                        .map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.label}
                          </option>
                        ))}
                    </select>
                    </div>
                  </details>}
                  <div className="row">
                    <button
                      className="btn btn-primary"
                      disabled={busy}
                      onClick={() => handleConnectPlatform(plat)}
                    >
                      {busy ? 'Aguardando conclusão...' : accessBlocked ? 'Conectar após resolver o acesso' : plat === 'olx' ? 'Conectar minha OLX' : 'Conectar meu Facebook Marketplace'}
                    </button>
                    <button className="btn btn-primary" disabled={st !== 'aguardando_usuario'} onClick={() => handleFinishLoginPlatform(plat)}>
                      Terminei o login
                    </button>
                    <button className="btn" disabled={busy || accessBlocked || !acc?.hasSession} onClick={() => handleCheckPlatform(plat)}>
                      Verificar sessão
                    </button>
                    <button className="btn" disabled={busy} onClick={() => handleIgnorePlatform(plat)}>
                      Ignorar por enquanto
                    </button>
                  </div>
                  {detail && st === 'falha_recuperavel' && (() => {
                    const used = detail.browserChannel || detail.result?.browserChannel || null;
                    const inv = detail.browserInventory || browserInventory;
                    const alternatives = (inv?.browsers || []).filter(
                      (b) => b.detectedOnDisk && b.id !== used
                    );
                    const officialAlts = alternatives.filter((b) => b.official);
                    const shownAlts = officialAlts.length ? officialAlts : alternatives;
                    return (
                      <div className="alert alert-info stack" role="status">
                        <div>
                          <strong>
                            {used ? `Falha técnica com o navegador "${used}".` : 'Falha técnica ao abrir a plataforma.'}
                          </strong>{' '}
                          {shownAlts.length > 0
                            ? 'Você pode testar com outro navegador compatível já disponível nesta máquina:'
                            : inv?.canProvisionChromium
                              ? 'Nenhum outro navegador oficial está pronto ainda. Posso baixar e preparar o Chromium embutido para testar:'
                              : 'Confira se o navegador está instalado e tente novamente.'}
                        </div>
                        <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
                          {shownAlts.map((alt) => (
                            <button
                              key={alt.id}
                              className="btn btn-sm"
                              disabled={busy || provisionBusy}
                              onClick={() => handleConnectPlatform(plat, alt.id)}
                            >
                              Tentar com {alt.label}
                            </button>
                          ))}
                          {inv?.canProvisionChromium && (
                            <button
                              className="btn btn-sm btn-primary"
                              disabled={busy || provisionBusy}
                              onClick={() => handleProvisionBrowser(true)}
                            >
                              {provisionBusy ? 'Baixando Chromium...' : 'Baixar e preparar Chromium embutido'}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })()}
                  {detail && (
                    <details className="tech-details">
                      <summary>Detalhes técnicos</summary>
                      <p className="muted">{detail.result?.reasonCode || detail.status || 'Sem código de diagnóstico'}</p>
                    </details>
                  )}
                </div>
              </div>
            );
          })()}

          {currentStep.id === 'E' && (
            <div className="stack">
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <h3 style={{ margin: 0 }}>Etapa E — Vincular WhatsApp ou Telegram</h3>
                <StatusBadge status={waConnected || tgConnected ? 'connected' : waIgnored ? 'ignorado' : waStatus?.status || 'disconnected'} />
              </div>
              <p className="muted">Conecte o WhatsApp ou o Telegram. Envie <strong>Desapega, testar conexão</strong> pelo canal escolhido e aguarde a resposta. Depois, use texto e fotos reais para cadastrar um celular.</p>
              <div className="grid-2">
                <div className="card stack">
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <strong>WhatsApp</strong>
                    <StatusBadge status={waStatus?.status || 'disconnected'} />
                  </div>

                  <label className="row" style={{ fontSize: 13 }}>
                    <input
                      type="checkbox"
                      checked={waDedicatedMode}
                      onChange={(e) => setWaDedicatedMode(e.target.checked)}
                    />
                    Usar número dedicado para o robô (opcional)
                  </label>

                  {!waDedicatedMode && (
                    <div className="alert alert-info" style={{ fontSize: 12 }}>
                      No modo mesmo número, envie no chat <strong>Você</strong> começando com{' '}
                      <code>Desapega,</code> ou enviando fotos + descrição, para não misturar notas pessoais.
                    </div>
                  )}

                  {waDedicatedMode && (
                    <div className="field">
                      <label htmlFor="wa-linked-phone">Número vinculado ao Desapega (robô)</label>
                      <input
                        id="wa-linked-phone"
                        className="input"
                        placeholder="5511988888888"
                        value={waLinkedPhone}
                        onChange={(e) => setWaLinkedPhone(e.target.value)}
                      />
                    </div>
                  )}

                  <div className="field">
                    <label htmlFor="wa-seller-phone">Número autorizado do vendedor (quem envia comandos)</label>
                    <input
                      id="wa-seller-phone"
                      className="input"
                      placeholder="5511999999999"
                      value={waSellerPhone}
                      onChange={(e) => setWaSellerPhone(e.target.value)}
                    />
                  </div>

                  <div className="row">
                    <button className="btn btn-primary" disabled={waBusy} onClick={() => handleWaConnect('qr')}>
                      {qrSrc ? 'Gerar novo QR Code' : 'Gerar QR Code'}
                    </button>
                    <button className="btn" disabled={waBusy} onClick={() => handleWaConnect('pair')}>
                      Parear por código
                    </button>
                    <button className="btn" onClick={loadWhatsApp}>
                      Atualizar
                    </button>
                    <button
                      className="btn"
                      disabled={waBusy}
                      onClick={handleWaRepair}
                    >
                      Backup e novo pareamento
                    </button>
                    <button
                      className="btn"
                      onClick={() => {
                        setWaIgnored(true);
                        setInfo('WhatsApp marcado como ignorado por enquanto.');
                      }}
                    >
                      Ignorar por enquanto
                    </button>
                  </div>
                  {waStatus?.disconnectReason === 'badSession' && <div className="alert alert-info" role="status">
                    O WhatsApp recusou a sessão antiga. Seus produtos e anúncios entram no backup local; os dados de autenticação antigos ficam preservados em cópia cifrada antes do novo pareamento.
                  </div>}
                  {waStatus?.disconnectReason === 'badSession' && <button className="btn" disabled={waBusy} onClick={handleWaRepair}>
                    Backup e novo pareamento
                  </button>}

                  {qrSrc && (
                    <div style={{ textAlign: 'center', padding: 8 }}>
                      <img
                        src={qrSrc}
                        alt="QR Code WhatsApp"
                        style={{ width: 190, height: 190, borderRadius: 8, border: '1px solid var(--border)' }}
                      />
                      <div className="muted" style={{ fontSize: 12 }}>
                        Escaneie com o WhatsApp no celular
                        {waQrSecondsLeft !== null ? ` • expira em ${waQrSecondsLeft}s` : ''}
                      </div>
                    </div>
                  )}

                  {waPairCode && (
                    <div className="alert alert-info">
                      Código de pareamento: <strong style={{ fontSize: 16, letterSpacing: 2 }}>{waPairCode}</strong>
                    </div>
                  )}

                  <div className="field">
                    <label htmlFor="wa-test-msg">Mensagem de teste</label>
                    <div className="row">
                      <input id="wa-test-msg" className="input" style={{ flex: 1 }} value={waTestMsg} onChange={(e) => setWaTestMsg(e.target.value)} />
                      <button className="btn" disabled={waBusy || !waConnected} onClick={handleWaTest}>
                        Enviar teste
                      </button>
                    </div>
                  </div>
                </div>

                <div className="card stack">
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <strong>Telegram</strong>
                    <StatusBadge status={tgConnected ? 'connected' : 'disconnected'} />
                  </div>
                  <p className="muted" style={{ margin: 0, fontSize: 12 }}>
                    Para usar o Telegram, informe o token do seu bot e o ID do chat privado.
                  </p>
                  <div className="field">
                    <label htmlFor="tg-bot-token">Bot Token</label>
                    <input id="tg-bot-token" className="input" type="password" placeholder="123456:ABC..." value={tgToken} onChange={(e) => setTgToken(e.target.value)} />
                  </div>
                  <div className="field">
                    <label htmlFor="tg-chat-id">Chat ID autorizado</label>
                    <input id="tg-chat-id" className="input" placeholder="Ex: 987654321" value={tgChatId} onChange={(e) => setTgChatId(e.target.value)} />
                  </div>
                  <div>
                    <button className="btn" disabled={!tgToken.trim()||!/^\d+$/.test(tgChatId.trim())} onClick={handleSaveTelegram}>Conectar Telegram</button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {currentStep.id === 'F' && (
            <div className="stack">
              <h3 style={{ margin: 0 }}>Etapa F — Regras Comerciais e Segurança</h3>
              <p className="muted" style={{ margin: 0 }}>
                Revise as diretrizes pré-configuradas que protegem você durante o atendimento automático e publicações.
              </p>
              <div className="card stack">
                <div className="field"><label htmlFor="rules-inbox-interval">Verificar novas mensagens</label><select id="rules-inbox-interval" className="input" value={rules.inboxIntervalMinutes??20} onChange={e=>setRules({...rules,inboxIntervalMinutes:Number(e.target.value)})}>{[5,10,15,20,30,60].map(n=><option key={n} value={n}>A cada {n} minutos{n===20?" (recomendado)":""}</option>)}</select><small className="muted">A verificacao so ocorre enquanto houver anuncios ativos. Nao precisa deixar um modelo de IA instalado.</small></div>
                <label className="row"><input type="checkbox" checked={rules.publicMeetingOnly} onChange={(e) => setRules({ ...rules, publicMeetingOnly: e.target.checked })} /> Somente encontro em local público e movimentado</label>
                <label className="row"><input type="checkbox" checked={rules.noTradeIns} onChange={(e) => setRules({ ...rules, noTradeIns: e.target.checked })} /> Recusar trocas (somente Pix ou dinheiro)</label>
                <label className="row"><input type="checkbox" checked={rules.noPaidBoosts} onChange={(e) => setRules({ ...rules, noPaidBoosts: e.target.checked })} /> Nunca contratar anúncios pagos ou impulsionamentos</label>
                <label className="row"><input type="checkbox" checked={rules.noResidentialAddress} onChange={(e) => setRules({ ...rules, noResidentialAddress: e.target.checked })} /> Nunca informar endereço residencial, telefone pessoal ou documentos</label>
                <label className="row"><input type="checkbox" checked={rules.neverInventSpecs} onChange={(e) => setRules({ ...rules, neverInventSpecs: e.target.checked })} /> Nunca inventar especificações, bateria ou nota fiscal</label>
                <label className="row"><input type="checkbox" checked={rules.requireApprovalForDiscountsAndClosing} onChange={(e) => setRules({ ...rules, requireApprovalForDiscountsAndClosing: e.target.checked })} /> Descontos fora da faixa autorizada e fechamento exigem decisão humana</label>
                <div className="field">
                  <label htmlFor="rules-meeting-place">Região / Shopping preferido para entrega (opcional)</label>
                  <input id="rules-meeting-place" className="input" placeholder="Ex: Shopping Eldorado ou metrô próximo" value={rules.meetingNeighborhood} onChange={(e) => setRules({ ...rules, meetingNeighborhood: e.target.value })} />
                </div>
                <div>
                  <button className="btn btn-primary" onClick={handleConfirmRules}>
                    <CheckCircle2 size={15} /> {rulesConfirmed ? 'Regras confirmadas' : 'Confirmar regras comerciais'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {currentStep.id === 'G' && (
            <div className="stack">
              <h3 style={{ margin: 0 }}>Etapa G — Diagnóstico Final</h3>
              <div className="card stack">
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <strong>Estado geral do Desapega</strong>
                      <StatusBadge status={readiness?.commercialReady ? 'ready' : 'homologacao_real'} label={readiness?.commercialReady ? 'Operação pronta' : 'Operação comercial pendente'} />
                </div>
                <div className="grid-3">
                  <div className="card" style={{ background: 'var(--surface-muted)' }}>
                    <div className="kpi-label">Ambiente local</div>
                    <div style={{ fontSize: 13, marginTop: 4 }}>
                      <StatusBadge status={prepState === 'nao_iniciado' ? diagState : prepState} />
                    </div>
                  </div>
                  <div className="card" style={{ background: 'var(--surface-muted)' }}>
                    <div className="kpi-label">Contas de venda</div>
                    <div style={{ fontSize: 13, marginTop: 4 }}>
                      OLX: {platformStates.olx === 'conectado' ? 'Conectada' : platformStates.olx === 'ignorado' ? 'Ignorada' : platformStates.olx === 'impedimento_externo' ? 'Acesso bloqueado' : 'Pendente'}
                      {' • '}
                      FB: {platformStates.facebook === 'conectado' ? 'Conectado' : platformStates.facebook === 'ignorado' ? 'Ignorado' : platformStates.facebook === 'impedimento_externo' ? 'Acesso bloqueado' : 'Pendente'}
                    </div>
                  </div>
                  <div className="card" style={{ background: 'var(--surface-muted)' }}>
                    <div className="kpi-label">Canal no celular</div>
                    <div style={{ fontSize: 13, marginTop: 4 }}>
                      {waConnected && tgConnected ? 'WhatsApp e Telegram' : waConnected ? 'WhatsApp conectado' : tgConnected ? 'Telegram conectado' : 'Pendente'}
                    </div>
                  </div>
                </div>
                <div className="stack">
                  {readiness&&<div className="stack" role="status"><strong>{readiness.commercialReady?'Requisitos comerciais verificados':'Configuração ainda não habilita vendas externas'}</strong>{Object.entries(readiness.platforms||{}).map(([id,p])=><div key={id} className="muted">{id==='olx'?'OLX':'Marketplace'}: {p.ready?'operações autorizadas e homologadas':({login_required:'login necessário',live_disabled:'operações externas desativadas',authorization_required:'autorização necessária',homologation_required:'homologação necessária'}[p.reason]||'pendente')} ({Object.keys(p.operations||{}).length-(p.pending?.length||0)}/{Object.keys(p.operations||{}).length})</div>)}<div className="muted">Canal do vendedor: {readiness.channels?.ready?'conectado':'pendente'} • IA: {readiness.ai?.provider||'regras locais'}</div></div>}
                  <div className="card stack">
                    <strong>Último passo: autorizar a operação comercial</strong>
                    <p className="muted">Com as contas conectadas e suas regras confirmadas, o Desapega poderá publicar e responder automaticamente sem solicitar aprovação por anúncio. Segurança, limites de preço, login e restrições de cada plataforma continuam sendo respeitados.</p>
                    {activationResult
                      ? <div role="status" className="alert alert-success">Operação ativada para: {activationResult.platforms.map(x=>x==='facebook'?'Facebook Marketplace':'OLX').join(' e ')}. Consulte o estado individual de cada plataforma no painel.</div>
                      : <>
                        <label className="row"><input type="checkbox" checked={ownerAuthorized} onChange={e=>setOwnerAuthorized(e.target.checked)} /> Sou titular das contas conectadas e autorizo publicação e atendimento automáticos dentro das regras informadas.</label>
                        <button className="btn btn-primary" type="button"
                          disabled={!rulesConfirmed||!ownerAuthorized||activatingCommerce||!accounts.some(a=>['olx','facebook'].includes(a.platform)&&a.status==='connected'&&a.hasSession)}
                          onClick={handleActivateCommerce}>
                          {activatingCommerce?'Verificando contas...':'Ativar publicação e atendimento'}
                        </button>
                        {!rulesConfirmed&&<div className="muted">Confirme as regras comerciais na etapa anterior.</div>}
                        {!accounts.some(a=>['olx','facebook'].includes(a.platform)&&a.status==='connected'&&a.hasSession)&&<div className="muted">Conecte e verifique pelo menos uma das contas para ativar. Você pode concluir a instalação e conectar depois.</div>}
                      </>}
                  </div>
                  <button className="btn btn-primary" disabled={finishing} onClick={handleFinishWizard}>
                    {finishing ? 'Finalizando...' : 'Ir para o Painel Principal'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="wizard-footer">
          <button
            className="btn"
            disabled={stepIndex === 0}
            onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
          >
            Voltar
          </button>
          <div className="row">
            <button className="btn" onClick={handleFinishWizard}>
              Concluir depois
            </button>
            {stepIndex < STEPS.length - 1 && (
              <button className="btn btn-primary" onClick={() => setStepIndex((i) => Math.min(STEPS.length - 1, i + 1))}>
                Próxima etapa
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
