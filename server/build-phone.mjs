import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { build } from 'esbuild';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(currentDir, '..');
const outDir = path.join(rootDir, 'dist', 'nodejs');

function readDotEnv() {
  const envPath = path.join(rootDir, '.env');
  if (!fs.existsSync(envPath)) {
    return {};
  }
  return dotenv.parse(fs.readFileSync(envPath, 'utf8'));
}

async function main() {
  const fileEnv = readDotEnv();
  const mongoUri = (process.env.MONGODB_URI || fileEnv.MONGODB_URI || '').trim();
  const mongoDbName = (process.env.MONGODB_DB_NAME || fileEnv.MONGODB_DB_NAME || 'yeswanth_jewellery').trim() || 'yeswanth_jewellery';

  if (!mongoUri) {
    console.warn('Warning: MONGODB_URI is empty in .env; the APK server will run without a remote database.');
  }

  fs.mkdirSync(outDir, { recursive: true });

  await build({
    entryPoints: [path.join(currentDir, 'phone.ts')],
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'cjs',
    outfile: path.join(outDir, 'index.cjs'),
    minify: true,
    legalComments: 'none',
    external: [
      'bridge',
      'vite',
      'kerberos',
      '@mongodb-js/zstd',
      'snappy',
      'mongodb-client-encryption',
      'gcp-metadata',
      'socks',
      '@aws-sdk/credential-providers',
      'aws4',
    ],
  });

  fs.writeFileSync(
    path.join(outDir, 'package.json'),
    JSON.stringify(
      {
        name: 'yj-phone-server',
        version: '1.0.0',
        private: true,
        main: 'index.cjs',
      },
      null,
      2
    ) + '\n',
    'utf8'
  );

  fs.writeFileSync(
    path.join(outDir, 'phone-config.json'),
    JSON.stringify(
      {
        MONGODB_URI: mongoUri,
        MONGODB_DB_NAME: mongoDbName,
      },
      null,
      2
    ) + '\n',
    'utf8'
  );

  console.log(`Built phone Node.js server into ${outDir}`);
}

main().catch((err) => {
  console.error('Failed to build phone server:', err);
  process.exit(1);
});
