import { createRouter, createWebHistory, type RouterHistory } from 'vue-router';
import CampaignLayout from './campaigns/CampaignLayout.vue';
import CampaignsPage from './campaigns/CampaignsPage.vue';
import CampaignFindTab from './campaigns/find/CampaignFindTab.vue';
import CampaignLeadsTab from './campaigns/leads/CampaignLeadsTab.vue';
import NewCampaignPage from './campaigns/NewCampaignPage.vue';
import CampaignSetupTab from './campaigns/setup/CampaignSetupTab.vue';
import { ROUTES } from './layout/navigation';

export function createAppRouter(history: RouterHistory = createWebHistory()) {
  return createRouter({
    history,
    routes: [
      { path: '/', redirect: { name: ROUTES.campaigns } },
      { path: '/campaigns', name: ROUTES.campaigns, component: CampaignsPage },
      { path: '/campaigns/new', name: ROUTES.campaignNew, component: NewCampaignPage },
      {
        path: '/campaigns/:campaignId',
        component: CampaignLayout,
        props: true,
        children: [
          { path: '', name: ROUTES.campaign, redirect: { name: ROUTES.campaignLeads } },
          { path: 'find', name: ROUTES.campaignFind, component: CampaignFindTab, props: true },
          { path: 'leads', name: ROUTES.campaignLeads, component: CampaignLeadsTab, props: true },
          { path: 'setup', name: ROUTES.campaignSetup, component: CampaignSetupTab, props: true },
        ],
      },
      { path: '/:unknown(.*)*', redirect: { name: ROUTES.campaigns } },
    ],
  });
}
