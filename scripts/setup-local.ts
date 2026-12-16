import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export interface SetupLocalResult {
  envPath: string;
  created: boolean;
  repairedPlaceholders: boolean;
}

export function renderLocalEnvFromTemplate(template: string): string {
  const pgPassword = randomBytes(24).toString('hex');
  const redisPassword = randomBytes(24).toString('hex');
  const storageSecret = randomBytes(24).toString('hex');
  const jwtSecret = randomBytes(48).toString('hex');
  const otpHmacSecret = randomBytes(48).toString('hex');

  return template
    .replace(/^POSTGRES_PASSWORD=CHANGE_ME$/m, `POSTGRES_PASSWORD=${pgPassword}`)
    .replace(
      /^DATABASE_URL=postgresql:\/\/([^:]+):CHANGE_ME@/m,
      `DATABASE_URL=postgresql://$1:${pgPassword}@`,
    )
    .replace(/^REDIS_PASSWORD=CHANGE_ME$/m, `REDIS_PASSWORD=${redisPassword}`)
    .replace(/^REDIS_URL=redis:\/\/:CHANGE_ME@/m, `REDIS_URL=redis://:${redisPassword}@`)
    .replace(/^S3_SECRET_KEY=CHANGE_ME$/m, `S3_SECRET_KEY=${storageSecret}`)
    .replace(
      /^JWT_SECRET=GENERATE_A_RANDOM_SECRET_AT_LEAST_32_BYTES$/m,
      `JWT_SECRET=${jwtSecret}`,
    )
    .replace(
      /^OTP_HMAC_SECRET=GENERATE_A_RANDOM_SECRET_AT_LEAST_32_BYTES$/m,
      `OTP_HMAC_SECRET=${otpHmacSecret}`,
    )
    .replaceAll('CHANGE_ME', () => randomBytes(24).toString('hex'))
    .replaceAll('GENERATE_A_RANDOM_SECRET_AT_LEAST_32_BYTES', () =>
      randomBytes(48).toString('hex'),
    );
}

export async function ensureLocalEnv(rootDir = resolve('.')): Promise<SetupLocalResult> {
  const templatePath = join(rootDir, '.env.example');
  const envPath = join(rootDir, '.env');
  await mkdir(join(rootDir, '.local', 'objects'), { recursive: true });

  if (!existsSync(envPath)) {
    const template = await readFile(templatePath, 'utf8');
    const content = renderLocalEnvFromTemplate(template);
    await writeFile(envPath, content, { encoding: 'utf8', flag: 'wx' });
    return { envPath, created: true, repairedPlaceholders: false };
  }

  const existing = await readFile(envPath, 'utf8');
  if (existing.includes('GENERATE_A_RANDOM_SECRET_AT_LEAST_32_BYTES')) {
    const repaired = existing.replaceAll('GENERATE_A_RANDOM_SECRET_AT_LEAST_32_BYTES', () =>
      randomBytes(48).toString('hex'),
    );
    await writeFile(envPath, repaired, 'utf8');
    return { envPath, created: false, repairedPlaceholders: true };
  }

  return { envPath, created: false, repairedPlaceholders: false };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  void ensureLocalEnv(resolve('.'))
    .then(result => {
      if (result.created) {
        console.log('Created untracked local configuration (.env) with distinct JWT_SECRET and OTP_HMAC_SECRET.');
      } else if (result.repairedPlaceholders) {
        console.log('Repaired unreplaced secret placeholder in existing .env without overwriting other values.');
      } else {
        console.log('Existing .env file kept unchanged.');
      }
    })
    .catch(err => {
      console.error(err);
      process.exitCode = 1;
    });
}
