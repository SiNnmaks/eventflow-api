import type { ServicesRepository } from './services.repo.js';

export class ServicesService {
  constructor(private readonly repository: ServicesRepository) {}

  findById(id: string) {
    return this.repository.findById(id);
  }
}
