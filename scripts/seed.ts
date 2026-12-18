import { runSeed, runSeedIfEmpty } from '../src/lib/seed';

async function main() {
  const force = process.argv.includes('--force');
  if (force) {
    await runSeed();
  } else {
    await runSeedIfEmpty();
    console.log('Database already seeded (use --force to reseed).');
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
