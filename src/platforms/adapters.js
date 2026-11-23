import { getPlatform, isAllowedUrl } from './registry.js';
import { prepareListingCopy } from '../policy.js';

/**
 * Uniform platform boundary. Operations intentionally remain unimplemented
 * until external integration and policy reviews are completed.
 */
export class MarketplaceAdapter {
  constructor(platformId) {
    if (!['olx','facebook'].includes(platformId)) throw new Error('Adaptador somente OLX/Facebook');
    this.platform=getPlatform(platformId);
  }
  capabilities() {
    return {
      id:this.platform.id,
      createLocalDraft:true,
      openForManualDemonstration:true,
      inspectCurrentPage:true,
      publishLive:false,
      monitorInbox:false,
      sendMessage:false,
      editLiveListing:false,
      closeLiveListing:false,
    };
  }
  createDraft(product) {return prepareListingCopy(product,this.platform.id);}
  async inspectCurrentPage(page) {
    const url=page.url();
    if(!isAllowedUrl(this.platform.id,url)) throw new Error('Janela fora do domínio permitido');
    // Only page structure; never extract buyer messages or stored credentials.
    return {
      platform:this.platform.id, url, title:await page.title(),
      fields:await page.locator('input:not([type="password"]):not([type="hidden"]),textarea,select').count(),
      buttons:await page.getByRole('button').count(),
      status:'read_only_inspection',
    };
  }
  async publish() { throw new Error('Publicação real não homologada; ação bloqueada.'); }
  async readInbox() { throw new Error('Leitura de inbox não homologada; ação bloqueada.'); }
  async sendMessage() { throw new Error('Envio de mensagem não homologado; ação bloqueada.'); }
  async updateListing() { throw new Error('Edição real não homologada; ação bloqueada.'); }
}
export const olxAdapter=new MarketplaceAdapter('olx');
export const facebookAdapter=new MarketplaceAdapter('facebook');
