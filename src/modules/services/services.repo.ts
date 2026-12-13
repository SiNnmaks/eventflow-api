import type { ServiceItem } from './services.types.js';

export interface ServicesRepository {
  findById(id: ServiceItem['id']): Promise<ServiceItem | null>;
}
