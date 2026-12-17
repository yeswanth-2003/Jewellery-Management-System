import fs from 'node:fs';
import path from 'node:path';

process.on('uncaughtException', (err) => {
  console.error('Phone server uncaught exception:', err);
});

process.on('unhandledRejection', (reason) => {
  console.error('Phone server unhandled rejection:', reason);
});

interface PhoneConfig {
  MONGODB_URI?: string;
  MONGODB_DB_NAME?: string;
}

interface BridgeModule {
  app?: {
    on?: (event: string, cb: (lock: { release: () => void }) => void) => void;
  };
  channel?: {
    post?: (event: string, ...args: unknown[]) => void;
  };
}

function loadPhoneConfig(): PhoneConfig {
  const candidates = [
    path.join(__dirname, 'phone-config.json'),
    path.join(process.cwd(), 'phone-config.json'),
  ];
  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath)) {
        const raw = fs.readFileSync(filePath, 'utf8');
        return JSON.parse(raw) as PhoneConfig;
      }
    } catch {
      // Ignore malformed/missing config candidate
    }
  }
  return {};
}

async function startPhoneServer(): Promise<void> {
  const cfg = loadPhoneConfig();

  process.env.YJ_MANUAL_START = '1';
  process.env.PHONE_SERVER = '1';
  process.env.NODE_ENV = 'production';
  process.env.HOST = '127.0.0.1';
  process.env.PORT = process.env.PORT || '38742';

  if (cfg.MONGODB_URI && !process.env.MONGODB_URI) {
    process.env.MONGODB_URI = cfg.MONGODB_URI;
  }
  if (cfg.MONGODB_DB_NAME && !process.env.MONGODB_DB_NAME) {
    process.env.MONGODB_DB_NAME = cfg.MONGODB_DB_NAME;
  }

  let bridge: BridgeModule | null = null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    bridge = require('bridge') as BridgeModule;
    bridge?.app?.on?.('pause', (lock) => {
      try {
        lock.release();
      } catch {
        // Ignore lock release errors
      }
    });
  } catch {
    bridge = null;
  }

  // Require server after setting process.env so top-level imports do not hoist ahead of env setup
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { createServer } = require('../server') as { createServer: () => Promise<void> };
  await createServer();
}

startPhoneServer().catch((err) => {
  console.error('Phone server failed to start:', err);
});
