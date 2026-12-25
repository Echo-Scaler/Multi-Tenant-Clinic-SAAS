import { runSeedCli, seedDatabase } from '../src/seed.js';

export { seedDatabase };

if (require.main === module) {
  void runSeedCli();
}
