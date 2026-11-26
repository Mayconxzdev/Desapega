import { spawn } from 'node:child_process';
import { redactSecrets } from '../security.js';

function formatBRL(cents) {
  return `R$ ${(Number(cents || 0) / 100).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Gera um pacote estruturado de handoff assistido quando uma restrição externa
 * (ex: CAPTCHA/2FA/Cloudflare) interrompe a automação, preservando dados públicos
 * do anúncio e mantendo `minPriceCents` e segredos estritamente fora do payload.
 */
export function buildAssistedHandoff(product, listing = null, platform = 'olx') {
  if (!product || typeof product !== 'object') {
    throw new Error('Produto inválido para gerar handoff assistido.');
  }
  const draftData = listing?.data || {};
  const title = String(draftData.title || product.title || '').trim();
  const priceCents = Number.isSafeInteger(draftData.priceCents) ? draftData.priceCents : product.priceCents;
  const description = String(draftData.description || product.description || '').trim();
  const photos = Array.isArray(product.photos) ? [...product.photos] : [];

  return redactSecrets({
    platform,
    mode: 'assisted_handoff',
    title,
    priceCents,
    priceFormatted: formatBRL(priceCents),
    description,
    location: String(draftData.location || product.location || ''),
    photos,
    clipboardSummary: `${title}\nPreço: ${formatBRL(priceCents)}\n\n${description}`.trim(),
    note: 'Limite privado (minPriceCents) preservado apenas no núcleo local.',
  });
}

/**
 * Envia notificação local discreta no desktop Windows via PowerShell sem interpolação
 * insegura (somente quando `enabled === true` em ambiente Windows).
 */
export function sendDesktopNotification({ title = 'Desapega Hybrid', body = '', enabled = false } = {}) {
  if (enabled !== true || process.platform !== 'win32') {
    return { sent: false, reason: 'disabled_or_non_windows' };
  }
  const safeTitle = String(title || 'Desapega Hybrid').replace(/[\r\n<>"]/g, ' ').slice(0, 80);
  const safeBody = String(body || '').replace(/[\r\n<>"]/g, ' ').slice(0, 200);
  const psScript = [
    'Add-Type -AssemblyName System.Windows.Forms;',
    '$n = New-Object System.Windows.Forms.NotifyIcon;',
    '$n.Icon = [System.Drawing.SystemIcons]::Information;',
    '$n.Visible = $true;',
    '$n.ShowBalloonTip(4000, $env:DESAPEGA_NOTIFY_TITLE, $env:DESAPEGA_NOTIFY_BODY, [System.Windows.Forms.ToolTipIcon]::Info);',
    'Start-Sleep -Milliseconds 500;',
    '$n.Dispose();',
  ].join(' ');

  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
    env: { ...process.env, DESAPEGA_NOTIFY_TITLE: safeTitle, DESAPEGA_NOTIFY_BODY: safeBody },
    stdio: 'ignore',
    windowsHide: true,
    detached: true,
  });
  child.unref();
  return { sent: true };
}
