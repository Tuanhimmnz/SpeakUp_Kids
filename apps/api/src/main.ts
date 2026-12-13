import 'reflect-metadata';
import 'dotenv/config';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ApiController } from './http.js';
import { configureHttpSurface } from './http-surface.js';
import { Platform } from './platform.js';

@Module({ controllers: [ApiController], providers: [{ provide: Platform, useFactory: () => new Platform() }] })
class ApiModule {}

const app = await NestFactory.create(ApiModule, { logger: false });
const platform = app.get(Platform);
await platform.init();
configureHttpSurface(app);
let dispatching = false;
let stopping = false;
let activeDispatch: Promise<unknown> | null = null;
const timer = setInterval(() => {
  if (dispatching || stopping) return;
  dispatching = true;
  const run = platform
    .dispatch()
    .catch(() => {
      console.error('DISPATCH_UNAVAILABLE');
    })
    .finally(() => {
      dispatching = false;
      if (activeDispatch === run) {
        activeDispatch = null;
      }
    });
  activeDispatch = run;
}, 2000);
const listenHost = process.env.HOST === '0.0.0.0' ? '0.0.0.0' : '127.0.0.1';
await app.listen(Number(process.env.PORT || 4000), listenHost);
console.log(listenHost === '0.0.0.0' ? 'SpeakUp API ready on container interface' : 'SpeakUp API ready on loopback');
const stop = async () => {
  if (stopping) return;
  stopping = true;
  clearInterval(timer);
  try {
    await app.close();
  } finally {
    if (activeDispatch) {
      await activeDispatch.catch(() => undefined);
    }
    await platform.close();
    process.stdin.pause();
  }
};
if (process.env.QA_CONTROL === '1' || process.argv.includes('--qa-control')) {
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', command => { if (String(command).trim() === 'stop') void stop(); });
}
process.once('SIGINT', () => { void stop(); });
process.once('SIGTERM', () => { void stop(); });
