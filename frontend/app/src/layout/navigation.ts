import { Megaphone, type LucideIcon } from 'lucide-vue-next';
import type { RouteLocationRaw } from 'vue-router';

export const ROUTES = {
  campaigns: 'campaigns',
  campaignNew: 'campaign-new',
  campaign: 'campaign',
  campaignFind: 'campaign-find',
  campaignLeads: 'campaign-leads',
  campaignSetup: 'campaign-setup',
} as const;

export interface NavItem {
  readonly label: string;
  readonly to: RouteLocationRaw;
  readonly icon: LucideIcon;
}

export interface RouteTab {
  readonly label: string;
  readonly to: RouteLocationRaw;
}

export interface BackLink {
  readonly label: string;
  readonly to: RouteLocationRaw;
}

export const NAV_ITEMS: readonly NavItem[] = [{ label: 'Campaigns', to: { name: ROUTES.campaigns }, icon: Megaphone }];

export const CAMPAIGNS_BACK: BackLink = { label: 'Campaigns', to: { name: ROUTES.campaigns } };

export type CampaignRouteName = (typeof ROUTES)['campaign' | 'campaignFind' | 'campaignLeads' | 'campaignSetup'];

export const campaignRoute = (campaignId: string, name: CampaignRouteName = ROUTES.campaign, query?: Record<string, string>): RouteLocationRaw => ({
  name,
  params: { campaignId },
  ...(query && Object.keys(query).length > 0 ? { query } : {}),
});

export function campaignTabs(campaignId: string): RouteTab[] {
  return [
    { label: 'Find', to: campaignRoute(campaignId, ROUTES.campaignFind) },
    { label: 'Leads', to: campaignRoute(campaignId, ROUTES.campaignLeads) },
    { label: 'Setup', to: campaignRoute(campaignId, ROUTES.campaignSetup) },
  ];
}
