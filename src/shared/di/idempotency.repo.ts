import { createHash } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import { logStorageOperation } from '../logger/storage-logger.js';

export interface IdempotencyRecord {
  idempotencyKey: string;
  endpoint: string;
  requestHash: string;
  statusCode: number;
  responseBody: unknown;
}

export interface IdempotencyWrite {
  idempotencyKey: string;
  endpoint: string;
  requestBody: unknown;
  statusCode: number;
}

export interface IdempotencyRepository {
  find(key: string, endpoint: string): Promise<IdempotencyRecord | null>;
  save(
    key: string,
    endpoint: string,
    requestBody: unknown,
    statusCode: number,
    responseBody: unknown,
  ): Promise<IdempotencyRecord>;
}

function stableSerialize(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableSerialize).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value).sort(([left], [right]) =>
      left.localeCompare(right),
    );
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableSerialize(item)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function hashIdempotencyRequest(value: unknown): string {
  return createHash('sha256').update(stableSerialize(value)).digest('hex');
}

export class InMemoryIdempotencyRepository implements IdempotencyRepository {
  private readonly records = new Map<string, IdempotencyRecord>();

  constructor(private readonly logger: FastifyBaseLogger) {}

  async find(key: string, endpoint: string): Promise<IdempotencyRecord | null> {
    logStorageOperation(this.logger, 'idempotency', 'find');
    const record = this.records.get(`${endpoint}\u0000${key}`);
    return record ? structuredClone(record) : null;
  }

  async save(
    key: string,
    endpoint: string,
    requestBody: unknown,
    statusCode: number,
    responseBody: unknown,
  ): Promise<IdempotencyRecord> {
    logStorageOperation(this.logger, 'idempotency', 'save');
    const record: IdempotencyRecord = {
      idempotencyKey: key,
      endpoint,
      requestHash: hashIdempotencyRequest(requestBody),
      statusCode,
      responseBody: structuredClone(responseBody),
    };
    this.records.set(`${endpoint}\u0000${key}`, record);
    return structuredClone(record);
  }
}
