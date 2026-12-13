import { randomBytes } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const template = await readFile('.env.example', 'utf8');
const password = randomBytes(24).toString('hex');
const redisPassword = randomBytes(24).toString('hex');
const secret = randomBytes(48).toString('hex');
const storageSecret = randomBytes(24).toString('hex');
const content = template.replaceAll('CHANGE_ME', password).replace('REDIS_PASSWORD=' + password, 'REDIS_PASSWORD=' + redisPassword).replace('redis://:' + password, 'redis://:' + redisPassword).replace('S3_SECRET_KEY=' + password, 'S3_SECRET_KEY=' + storageSecret).replace('GENERATE_A_RANDOM_SECRET_AT_LEAST_32_BYTES', secret);
await writeFile('.env', content, { flag: 'wx' });
await mkdir('.local/objects', { recursive: true });
console.log('Created untracked local configuration. Existing .env files are never overwritten.');
