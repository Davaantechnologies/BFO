import { runSeed } from '../src/lib/seed';

async function main() {
  await runSeed();
  console.log('Database reset and reseeded. Login with owner@demo.com / demo123');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
