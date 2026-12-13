import { randomUUID } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import { logStorageOperation } from '../../shared/logger/storage-logger.js';
import type { CreateServiceInput, ServiceItem } from './services.types.js';

export interface ServicesRepository {
  create(input: CreateServiceInput): Promise<ServiceItem>;
  findById(id: ServiceItem['id']): Promise<ServiceItem | null>;
  findByIds(ids: string[]): Promise<ServiceItem[]>;
  list(): Promise<ServiceItem[]>;
}

export class InMemoryServicesRepository implements ServicesRepository {
  private readonly records = new Map<string, ServiceItem>();

  constructor(private readonly logger: FastifyBaseLogger) {}

  async create(input: CreateServiceInput): Promise<ServiceItem> {
    logStorageOperation(this.logger, 'services', 'create');
    const service: ServiceItem = {
      ...input,
      id: randomUUID(),
      createdAt: new Date().toISOString(),
    };
    this.records.set(service.id, service);
    return structuredClone(service);
  }

  async findById(id: string): Promise<ServiceItem | null> {
    logStorageOperation(this.logger, 'services', 'findById');
    const service = this.records.get(id);
    return service ? structuredClone(service) : null;
  }

  async findByIds(ids: string[]): Promise<ServiceItem[]> {
    logStorageOperation(this.logger, 'services', 'findByIds');
    return ids.flatMap((id) => {
      const service = this.records.get(id);
      return service ? [structuredClone(service)] : [];
    });
  }

  async list(): Promise<ServiceItem[]> {
    logStorageOperation(this.logger, 'services', 'list');
    return [...this.records.values()].map((service) =>
      structuredClone(service),
    );
  }
}
