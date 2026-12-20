import { runSeed } from '../src/lib/seed';

async function main() {
  if (process.env.NODE_ENV === 'production') {
    console.error('Demo reset is permanently disabled in production.');
    process.exit(1);
  }
  if (process.env.DATABASE_URL && process.env.BFO_ALLOW_DESTRUCTIVE_SEED !== 'true') {
    console.error(
      'Refusing to wipe a Postgres database. This is a destructive operation — ' +
        'set BFO_ALLOW_DESTRUCTIVE_SEED=true only for disposable development databases.',
    );
    process.exit(1);
  }
  await runSeed();
  console.log('Database reset and reseeded. Login with owner@demo.com / demo123');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
