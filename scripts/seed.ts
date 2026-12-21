import { runSeed, runSeedIfEmpty } from '../src/lib/seed';

async function main() {
  if (process.env.NODE_ENV === 'production') {
    console.error('Demo seed/reseed is permanently disabled in production.');
    process.exit(1);
  }
  const force = process.argv.includes('--force');
  if (force && process.env.DATABASE_URL && process.env.BFO_ALLOW_DESTRUCTIVE_SEED !== 'true') {
    console.error(
      'Refusing to wipe a Postgres database. This is a destructive operation — ' +
        'set BFO_ALLOW_DESTRUCTIVE_SEED=true only for disposable development databases.',
    );
    process.exit(1);
  }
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
