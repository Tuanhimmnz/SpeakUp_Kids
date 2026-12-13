import { SpeechJob } from '@speakup/contracts';

export function formatJobFailureEvent(data: unknown): string {
  const parsed = SpeechJob.safeParse(data);
  return JSON.stringify({ code: 'JOB_FAILED', ...(parsed.success ? { correlationId: parsed.data.correlationId } : {}) });
}
