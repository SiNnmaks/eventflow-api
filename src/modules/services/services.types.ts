import type { MoneyCents, UUID } from '../../shared/types/common.js';

export type ServicePriceType = 'fixed' | 'hourly';

export interface ServiceItem {
  id: UUID;
  name: string;
  category: string;
  priceType: ServicePriceType;
  priceCents: MoneyCents;
}
