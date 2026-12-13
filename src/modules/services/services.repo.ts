import { randomUUID } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import { logStorageOperation } from '../../shared/logger/storage-logger.js';
import type { Sql } from 'postgres';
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

interface ServiceRow {
  id: string;
  name: string;
  category: string;
  price_type: 'fixed' | 'hourly';
  price_cents: number;
  created_at: Date | string;
}

function mapService(row: ServiceRow): ServiceItem {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    priceType: row.price_type,
    priceCents: row.price_cents,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export class PostgresServiceRepository implements ServicesRepository {
  constructor(
    private readonly sql: Sql,
    private readonly logger: FastifyBaseLogger,
  ) {}

  async create(input: CreateServiceInput): Promise<ServiceItem> {
    logStorageOperation(this.logger, 'services', 'create');
    const id = randomUUID();
    const [row] = await this.sql`
      INSERT INTO services (id, name, category, price_type, price_cents)
      VALUES (${id}, ${input.name}, ${input.category}, ${input.priceType}, ${input.priceCents})
      RETURNING id, name, category, price_type, price_cents, created_at
    `;
    if (!row) throw new Error('Inserted service was not returned');
    return mapService(row as unknown as ServiceRow);
  }

  async findById(id: string): Promise<ServiceItem | null> {
    logStorageOperation(this.logger, 'services', 'findById');
    const [row] = await this.sql`
      SELECT id, name, category, price_type, price_cents, created_at
      FROM services WHERE id = ${id}
    `;
    return row ? mapService(row as unknown as ServiceRow) : null;
  }

  async findByIds(ids: string[]): Promise<ServiceItem[]> {
    logStorageOperation(this.logger, 'services', 'findByIds');
    if (ids.length === 0) return [];
    const rows = await this.sql`
      SELECT id, name, category, price_type, price_cents, created_at
      FROM services WHERE id = ANY(${ids}::uuid[])
    `;
    const servicesById = new Map(
      rows.map((row) => {
        const service = mapService(row as unknown as ServiceRow);
        return [service.id, service] as const;
      }),
    );
    return ids.flatMap((id) => {
      const service = servicesById.get(id);
      return service ? [service] : [];
    });
  }

  async list(): Promise<ServiceItem[]> {
    logStorageOperation(this.logger, 'services', 'list');
    const rows = await this.sql`
      SELECT id, name, category, price_type, price_cents, created_at
      FROM services ORDER BY created_at, id
    `;
    return rows.map((row) => mapService(row as unknown as ServiceRow));
  }
}
