import type { ServicesRepository } from './services.repo.js';
import type { CreateServiceInput } from './services.types.js';

export class ServicesService {
  constructor(private readonly repository: ServicesRepository) {}

  create(input: CreateServiceInput) {
    return this.repository.create(input);
  }

  list() {
    return this.repository.list();
  }
}
