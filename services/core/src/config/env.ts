import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serviceRoot = path.resolve(__dirname, '../..');
const repoRoot = path.resolve(serviceRoot, '../..');

// Load repo root .env first, then local services/core/.env (without overriding existing process.env)
dotenv.config({ path: path.join(repoRoot, '.env'), override: false });
dotenv.config({ path: path.join(serviceRoot, '.env'), override: false });

const booleanFromEnv = z
  .union([z.boolean(), z.string()])
  .transform((val) => {
    if (typeof val === 'boolean') return val;
    return ['1', 'true', 'yes', 'on'].includes(val.trim().toLowerCase());
  });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),

  // PostgreSQL
  DATABASE_URL: z
    .string()
    .min(1)
    .default('postgresql://eval_grand:eval_grand_dev@localhost:5432/eval_grand'),

  // HTTP Server
  CORE_PORT: z.coerce.number().int().positive().default(3000),
  CORE_APP_DOMAIN: z.string().min(1).default('eval-grand.lowres.my.id'),
  APP_DOMAIN: z.string().optional(),
  CORE_CORS_ORIGIN: z.string().default('http://localhost:5173'),
  CORE_API_BASE_URL: z.string().default('http://localhost:3000'),

  // Auth & Internal API Key
  CORE_INTERNAL_API_KEY: z.string().min(1).default('change-me-internal-ai-key'),
  CORE_SESSION_TTL_HOURS: z.coerce.number().int().positive().default(168),
  CORE_SESSION_COOKIE_NAME: z.string().min(1).default('eg_session'),
  CORE_COOKIE_SECURE: booleanFromEnv.default(false),

  // Media / Uploads / BlockObject
  HF_REPO: z.string().default(''),
  CORE_UPLOAD_DIR: z.string().default('./uploads'),
  CORE_MAX_UPLOAD_MB: z.coerce.number().positive().default(10),

  // SLA Worker
  CORE_SLA_SWEEP_INTERVAL_MS: z.coerce.number().int().positive().default(60000),

  // RabbitMQ
  RABBITMQ_HOST: z.string().default('localhost'),
  RABBITMQ_PORT: z.coerce.number().int().positive().default(5672),
  RABBITMQ_USER: z.string().default('guest'),
  RABBITMQ_PASSWORD: z.string().default('guest'),
  RABBITMQ_VHOST: z.string().default('/'),
  RABBITMQ_URL: z.string().optional(),

  CORE_RMQ_EXCHANGE: z.string().default('core'),
  CORE_RMQ_REPORT_ROUTING_KEY: z.string().default('report'),
  CORE_RMQ_AUDIT_RESULT_ROUTING_KEY: z.string().default('audit_authority_message'),

  AI_EXCHANGE: z.string().default('ai'),
  AI_AUDIT_AUTHORITY_ROUTING_KEY: z.string().default('audit_authority_message'),

  CRAWLER_RMQ_EXCHANGE: z.string().default('crawler'),
  CRAWLER_RMQ_GATHER_ROUTING_KEY: z.string().default('gather'),

  // Seed / Bootstrap Accounts
  CORE_ADMIN_EMAIL: z.string().email().default('admin@eval-grand.lowres.my.id'),
  CORE_ADMIN_PASSWORD: z.string().min(8).default('change-me-admin'),
  CORE_VERIFIER_EMAIL: z.string().email().default('verifier@eval-grand.lowres.my.id'),
  CORE_VERIFIER_PASSWORD: z.string().min(8).default('change-me-verifier'),
});

const parsed = envSchema.parse(process.env);

function buildRabbitMqUrl(cfg: z.infer<typeof envSchema>): string {
  if (cfg.RABBITMQ_URL && cfg.RABBITMQ_URL.trim().length > 0) {
    return cfg.RABBITMQ_URL.trim();
  }
  const user = encodeURIComponent(cfg.RABBITMQ_USER);
  const pass = encodeURIComponent(cfg.RABBITMQ_PASSWORD);
  const vhost = cfg.RABBITMQ_VHOST.startsWith('/')
    ? encodeURIComponent(cfg.RABBITMQ_VHOST.slice(1))
    : encodeURIComponent(cfg.RABBITMQ_VHOST);
  return `amqp://${user}:${pass}@${cfg.RABBITMQ_HOST}:${cfg.RABBITMQ_PORT}/${vhost}`;
}

export const env = {
  ...parsed,
  APP_DOMAIN: parsed.APP_DOMAIN?.trim() || parsed.CORE_APP_DOMAIN,
  RABBITMQ_URL: buildRabbitMqUrl(parsed),
  RESOLVED_UPLOAD_DIR: path.isAbsolute(parsed.CORE_UPLOAD_DIR)
    ? parsed.CORE_UPLOAD_DIR
    : path.resolve(serviceRoot, parsed.CORE_UPLOAD_DIR),
} as const;

export type Env = typeof env;
