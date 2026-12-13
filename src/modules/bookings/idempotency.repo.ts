import type { FastifyBaseLogger } from 'fastify';
import type { Sql } from 'postgres';
import { logStorageOperation } from '../../shared/logger/storage-logger.js';
import { hashIdempotencyRequest } from '../../shared/di/idempotency.repo.js';
import type {
  IdempotencyRecord,
  IdempotencyRepository,
} from '../../shared/di/idempotency.repo.js';

interface IdempotencyRow {
  idempotency_key: string;
  endpoint: string;
  request_hash: string;
  status_code: number;
  response_body: unknown;
}

function mapRecord(row: IdempotencyRow): IdempotencyRecord {
  return {
    idempotencyKey: row.idempotency_key,
    endpoint: row.endpoint,
    requestHash: row.request_hash,
    statusCode: row.status_code,
    responseBody:
      typeof row.response_body === 'string'
        ? JSON.parse(row.response_body)
        : row.response_body,
  };
}

export class PostgresIdempotencyRepository implements IdempotencyRepository {
  constructor(
    private readonly sql: Sql,
    private readonly logger: FastifyBaseLogger,
  ) {}

  async find(key: string, endpoint: string): Promise<IdempotencyRecord | null> {
    logStorageOperation(this.logger, 'idempotency', 'find');
    const [row] = await this.sql<IdempotencyRow[]>`
      SELECT idempotency_key, endpoint, request_hash, status_code, response_body
      FROM idempotency_keys
      WHERE idempotency_key = ${key} AND endpoint = ${endpoint}
    `;
    return row ? mapRecord(row) : null;
  }

  async save(
    key: string,
    endpoint: string,
    requestBody: unknown,
    statusCode: number,
    responseBody: unknown,
  ): Promise<IdempotencyRecord> {
    logStorageOperation(this.logger, 'idempotency', 'save');
    const responseJson = JSON.stringify(responseBody);
    if (responseJson === undefined) {
      throw new TypeError('Idempotency response must be JSON serializable');
    }
    const [row] = await this.sql<IdempotencyRow[]>`
      INSERT INTO idempotency_keys (
        idempotency_key, endpoint, request_hash, status_code, response_body
      ) VALUES (
        ${key}, ${endpoint}, ${hashIdempotencyRequest(requestBody)},
        ${statusCode}, ${responseJson}::jsonb
      )
      RETURNING idempotency_key, endpoint, request_hash, status_code, response_body
    `;
    if (!row) throw new Error('Inserted idempotency key was not returned');
    return mapRecord(row);
  }
}
